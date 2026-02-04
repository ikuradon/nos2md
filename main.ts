import { NostrFetcher } from "nostr-fetch";
import { nip19 } from "nostr-tools";
import { Eta } from "eta";
import { parseArgs } from "@std/cli/parse-args";
import { ensureDir, fileExists, groupByDay, toTemplateEvent, getDateParts, expandPathTemplate } from "./utils.ts";

interface Config {
  relays: string[];
  npub: string;
  outputDir: string;
  timezone: string;
  daysBack: number;
  templateDir?: string;
  templateFile?: string;
  linkPrefix?: string;
}

async function loadConfig(path: string): Promise<Config> {
  const text = await Deno.readTextFile(path);
  return JSON.parse(text) as Config;
}

function npubToHex(npub: string): string {
  const decoded = nip19.decode(npub);
  if (decoded.type !== "npub") {
    throw new Error(`Expected npub, got ${decoded.type}`);
  }
  return decoded.data as string;
}

function printHelp() {
  console.log(`nos2md - Fetch Nostr text notes and export as daily Markdown files

Usage:
  deno task start [options]

Options:
  -c, --config <path>   Path to config file (default: config.json)
  -d, --days <number>   Override daysBack from config
  -o, --output <path>   Override outputDir from config
  -h, --help            Show this help message`);
}

async function main() {
  const args = parseArgs(Deno.args, {
    string: ["config", "output"],
    alias: {
      c: "config",
      d: "days",
      o: "output",
      h: "help",
    },
    boolean: ["help"],
    default: {
      config: "config.json",
    },
  });

  if (args.help) {
    printHelp();
    Deno.exit(0);
  }

  const configPath = args.config;
  console.log(`📄 Loading config from: ${configPath}`);
  const config = await loadConfig(configPath);

  // CLI overrides
  if (args.days) config.daysBack = Number(args.days);
  if (args.output) config.outputDir = args.output;

  // Template engine setup
  const templateDir = new URL(config.templateDir ?? "./templates", `file://${Deno.cwd()}/`).pathname;
  const templateFile = config.templateFile ?? "daily.md";
  const eta = new Eta({
    views: templateDir,
    autoEscape: false,
  });

  const hexPubkey = npubToHex(config.npub);
  console.log(`🔑 Pubkey: ${hexPubkey.slice(0, 8)}...`);
  console.log(`📡 Relays: ${config.relays.join(", ")}`);
  console.log(`📅 Fetching last ${config.daysBack} days`);
  console.log(`🎨 Template: ${templateDir}/${templateFile}.eta`);

  const fetcher = NostrFetcher.init();
  const since = Math.floor(
    (Date.now() - config.daysBack * 24 * 60 * 60 * 1000) / 1000
  );

  try {
    console.log(`\n⏳ Fetching events...`);
    const events = await fetcher.fetchAllEvents(
      config.relays,
      { kinds: [1], authors: [hexPubkey] },
      { since },
      { sort: true }
    );

    console.log(`✅ Fetched ${events.length} events`);

    if (events.length === 0) {
      console.log("📭 No events found.");
      return;
    }

    // Group events by day
    const grouped = groupByDay(events, config.timezone);

    // Ensure output directory exists
    await ensureDir(config.outputDir);

    // Render and write daily markdown files
    let totalFiles = 0;
    const linkPrefix = config.linkPrefix ?? "https://njump.me/";
    for (const [date, dayEvents] of Object.entries(grouped)) {
      const templateEvents = dayEvents.map((ev) =>
        toTemplateEvent(ev, config.timezone, config.relays, linkPrefix)
      );

      const rendered = eta.render(templateFile, {
        date,
        events: templateEvents,
        npub: config.npub,
        timezone: config.timezone,
      });

      // Expand output path template with date parts
      const dateParts = getDateParts(dayEvents[0].created_at, config.timezone);
      const outputDir = expandPathTemplate(config.outputDir, dateParts);
      await ensureDir(outputDir);

      // Find available filename (add suffix if file exists)
      let filename = `${date}.md`;
      let filepath = `${outputDir}/${filename}`;
      let suffix = 0;

      while (await fileExists(filepath)) {
        suffix++;
        filename = `${date}-${suffix}.md`;
        filepath = `${outputDir}/${filename}`;
      }

      await Deno.writeTextFile(filepath, rendered);
      if (suffix > 0) {
        console.log(`📝 ${outputDir}/${filename} (${dayEvents.length} notes, suffix added)`);
      } else {
        console.log(`📝 ${outputDir}/${filename} (${dayEvents.length} notes)`);
      }
      totalFiles++;
    }

    console.log(`\n🎉 Done! Wrote ${totalFiles} files.`);
  } finally {
    fetcher.shutdown();
  }
}

main();

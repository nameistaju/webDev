import { ensureCompanionRuntimeSettings } from './config.js';
import { startCompanionServer } from './server.js';

async function main() {
  const settings = await ensureCompanionRuntimeSettings();
  const handle = await startCompanionServer(settings);

  console.log('Web Inspector Studio Local Companion running');
  console.log(`  URL:          ${handle.url}`);
  console.log(`  Config file:  ${settings.configPath}`);
  console.log(`  Output root:  ${settings.approvedRootDir}`);
  console.log(
    `  Auth Token:   configured (${settings.token.length} chars — stored securely in ${settings.configPath})`,
  );
  console.log('');
  console.log(
    'Copy the "token" value from companion-config.json into Web Inspector Studio -> Settings -> AI & MCP (or Clone -> Companion Settings).',
  );

  const shutdown = () => {
    void handle.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('Failed to start Web Inspector Studio Local Companion:', error);
  process.exit(1);
});

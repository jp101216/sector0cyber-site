// Writes each engine into a script file. The page's policy allows no network requests at all, not
// even to its own site, so the engine has to arrive as a script.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const [from, to] = process.argv.slice(2);
const note = '// Built from ../blood by blood/build.sh. Edit the source there, not this file.\n';
const wasm = (name) => `S0.${name} = ${JSON.stringify(readFileSync(`${from}/${name}.wasm`).toString('base64'))};\n`;
const rules = readdirSync('rules').sort().map((name) => ({ name, text: readFileSync(`rules/${name}`, 'utf8') }));
writeFileSync(`${to}/text-engine.js`, `${note}self.S0 = self.S0 || {};\n${wasm('text')}`);
writeFileSync(`${to}/log-engine.js`, `${note}self.S0 = self.S0 || {};\n${wasm('log')}S0.rules = ${JSON.stringify(rules)};\nS0.sample = ${JSON.stringify(readFileSync('sample.jsonl', 'utf8'))};\n`);

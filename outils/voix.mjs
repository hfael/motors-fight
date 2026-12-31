// Enregistre avec ElevenLabs les phrases du commentateur qui manquent dans public/voix.
// La clé vient de l'environnement et ne doit jamais entrer dans le dépôt :
//   node --env-file=<fichier .env> outils/voix.mjs <identifiant de la voix> [nombre maximal de phrases]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const [voice, most = 'Infinity'] = process.argv.slice(2);
const dir = 'public/voix/';
const vite = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom', logLevel: 'error' });
const { everySentence, RIVALS } = await vite.ssrLoadModule('/src/core/phrases.ts');
const { TRACKS } = await vite.ssrLoadModule('/src/core/track.ts');
await vite.close();
const all = everySentence(RIVALS, TRACKS.map((t) => t.name), RIVALS.length + 1, TRACKS[0].laps);

/** Intonation : ce qui se passe en piste se crie, le reste se raconte. */
function acted(text) {
  if (/VICTOIRE|Victoire|gagné|Bravo|en tête !$|prend la tête|Il l’a fait/i.test(text)) return `[screaming] ${text}`;
  if (/parti !|départ !|Dernier|dernier|double|dépassement|devant|d’un coup|prend la première/.test(text)) return `[shouting] ${text}`;
  return text.endsWith('!') ? `[excited] ${text}` : text;
}
const fileOf = (text) => `${createHash('sha1').update(`${voice}|${text}`).digest('hex').slice(0, 10)}.mp3`;
const index = Object.fromEntries(all.map((text) => [text, fileOf(text)]));
const missing = all.filter((text) => !existsSync(dir + index[text])).slice(0, Number(most));
console.log(`${all.length} phrases, ${missing.length} à enregistrer, ${missing.map(acted).join('').length} caractères`);
if (!voice || voice === 'compte') process.exit(0);

const queue = [...missing];
const failed = [];
async function work() {
  for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
    for (let attempt = 1; ; attempt++) {
      const reply = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: acted(text), model_id: 'eleven_v4', language_code: 'fr', voice_settings: { stability: 0 } }),
      });
      if (reply.ok) {
        writeFileSync(dir + index[text], Buffer.from(await reply.arrayBuffer()));
        break;
      }
      if (attempt === 8 || ![429, 500, 502, 503].includes(reply.status)) {
        failed.push(`${text} : ${reply.status} ${(await reply.text()).slice(0, 160)}`);
        break;
      }
      await new Promise((done) => setTimeout(done, 1500 * attempt));
    }
    if (failed.length > 5) return;
  }
}
await Promise.all([work(), work(), work()]);
console.log(`${failed.length} échecs`, ...failed.slice(0, 6));

const kept = Object.fromEntries(Object.entries(index).filter(([, file]) => existsSync(dir + file)));
writeFileSync(`${dir}index.json`, JSON.stringify(kept));
// Les enregistrements d'une ancienne voix ou d'une ancienne phrase ne servent plus.
if (failed.length === 0 && most === 'Infinity') for (const file of readdirSync(dir)) if (file.endsWith('.mp3') && !Object.values(kept).includes(file)) unlinkSync(dir + file);
console.log(`${Object.keys(kept).length} phrases prêtes`);

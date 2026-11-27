import { readFile } from 'node:fs/promises';
import WordExtractor from 'word-extractor';

try {
  const [source, limit] = process.argv.slice(2);
  const bytes = await readFile(source);
  const signature = Buffer.from('d0cf11e0a1b11ae1', 'hex');
  if (!bytes.subarray(0, signature.length).equals(signature)) process.exit(21);
  const document = await new WordExtractor().extract(bytes);
  const text = [document.getBody(), document.getTextboxes({ includeHeadersAndFooters: false }),
    document.getFootnotes(), document.getEndnotes(), document.getHeaders()].map(part => part.trim()).filter(Boolean).join('\n\n');
  if (text.length > Number(limit)) process.exit(22);
  process.stdout.write(text);
} catch {
  process.exitCode = 21;
}

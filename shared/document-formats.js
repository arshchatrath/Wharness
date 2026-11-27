const types = { pdf: 'PDF', docx: 'Word', doc: 'Word (legacy)' };

export function documentType(name) {
  const extension = /\.(pdf|docx?)$/i.exec(name)?.[1].toLowerCase();
  return extension ? types[extension] : null;
}

const megabyte = 1024 ** 2;
export const maxImportBytes = 24 * megabyte;
export const fileImportLimit = name => (documentType(name) ? 12 : 2) * megabyte;
export const maxTextBytes = 64 * 1024;
const textExtensions = new Set(['.md', '.txt', '.json', '.jsonl', '.csv', '.tsv', '.yaml', '.yml', '.xml', '.html', '.css', '.js', '.jsx', '.ts', '.tsx', '.py', '.sql', '.toml', '.ini', '.rst', '.log']);

export function canAttach(name, size) {
  if (documentType(name)) return size <= fileImportLimit(name);
  const extension = name.lastIndexOf('.');
  return extension > 0 && size <= maxTextBytes && textExtensions.has(name.slice(extension).toLowerCase());
}

export const selectionLimits = { skills: 8, files: 8, connectors: 5 };

export function privateName(name) {
  return /^(?:\.env(?:\.|$)|\.git$|\.evon-harness$|\.venv$|node_modules$)/i.test(name);
}

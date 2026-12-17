/** Collect files from drops (including whole folder trees) and <input type=file>. */
export interface NamedFile { name: string; file: Blob; }

function readEntry(entry: any, path: string, out: NamedFile[]): Promise<void> {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((f: File) => { out.push({ name: path + f.name, file: f }); resolve(); }, () => resolve());
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const all: any[] = [];
      const next = () => reader.readEntries(async (batch: any[]) => {
        if (!batch.length) {
          for (const e of all) await readEntry(e, `${path}${entry.name}/`, out);
          resolve();
        } else { all.push(...batch); next(); }
      }, () => resolve());
      next();
    } else resolve();
  });
}

export async function filesFromDrop(dt: DataTransfer): Promise<NamedFile[]> {
  const out: NamedFile[] = [];
  const entries = [...dt.items].map((it) => (it.kind === 'file' ? (it as any).webkitGetAsEntry?.() : null));
  if (entries.some(Boolean)) {
    for (const e of entries) if (e) await readEntry(e, '', out);
  } else {
    for (const f of dt.files) out.push({ name: f.name, file: f });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function filesFromInput(list: FileList | null): NamedFile[] {
  return [...(list ?? [])].map((f) => ({ name: (f as any).webkitRelativePath || f.name, file: f }));
}

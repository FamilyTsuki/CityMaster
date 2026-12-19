import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

const fileQueues = new Map();

function runExclusive(filePath, task) {
  const previous = fileQueues.get(filePath) || Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => {});
  fileQueues.set(filePath, tail);
  tail.then(() => {
    if (fileQueues.get(filePath) === tail) {
      fileQueues.delete(filePath);
    }
  });
  return run;
}

export async function readJsonFile(filePath, fallback) {
  let content;
  try {
    content = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return structuredClone(fallback);
    throw error;
  }
  if (!content.trim()) return structuredClone(fallback);
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error.message}`);
  }
}

const DIRECTORY_NOT_WRITABLE = new Set(['EACCES', 'EPERM', 'EROFS']);
let directWriteWarned = false;

async function resolveWriteTarget(filePath) {
  try {
    return await fs.realpath(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return filePath;
    throw error;
  }
}

export async function writeJsonFile(filePath, data) {
  const content = JSON.stringify(data, null, 2);
  const target = await resolveWriteTarget(filePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const existingMode = await fs.stat(target).then(
    (stats) => stats.mode & 0o777,
    () => null,
  );

  const tmpPath = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (existingMode === null || !DIRECTORY_NOT_WRITABLE.has(error.code)) throw error;
    if (!directWriteWarned) {
      directWriteWarned = true;
      console.warn(
        `[jsonStore] Dossier ${path.dirname(target)} non modifiable par le serveur : ` +
          'écriture directe des fichiers JSON (non atomique).',
      );
    }
    await fs.writeFile(target, content, 'utf8');
    return;
  }

  try {
    if (existingMode !== null) await fs.chmod(tmpPath, existingMode);
    await fs.rename(tmpPath, target);
  } catch (error) {
    await fs.rm(tmpPath, { force: true });
    throw error;
  }
}

export function updateJsonFile(filePath, fallback, mutator) {
  return runExclusive(filePath, async () => {
    const data = await readJsonFile(filePath, fallback);
    const result = await mutator(data);
    await writeJsonFile(filePath, data);
    return result;
  });
}

export function replaceJsonFile(filePath, data) {
  return runExclusive(filePath, () => writeJsonFile(filePath, data));
}

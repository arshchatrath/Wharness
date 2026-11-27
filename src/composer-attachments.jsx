import { useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { selectionLimits } from '../shared/harness-policy';
import { requestJSON } from './api';
import { canAttach } from '../shared/document-formats';
import { uploadHarnessFiles } from './harness';

const isFileDrag = event => event.dataTransfer?.types.includes('Files');

export function useFileDrop({ activeReply, routeRevision, availableSlots, onAttach, onNotice }) {
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const upload = useRef(false);
  const dragDepth = useRef(0);

  function reset() {
    dragDepth.current = 0;
    setOver(false);
  }

  useEffect(() => {
    function avoidFileNavigation(event) {
      if (isFileDrag(event) && !event.defaultPrevented) event.preventDefault();
      if (event.type === 'drop') reset();
    }
    window.addEventListener('dragover', avoidFileNavigation);
    window.addEventListener('drop', avoidFileNavigation);
    return () => {
      window.removeEventListener('dragover', avoidFileNavigation);
      window.removeEventListener('drop', avoidFileNavigation);
    };
  }, []);

  function blocked() {
    return Boolean(activeReply.current || upload.current);
  }

  function onDragEnter(event) {
    if (!isFileDrag(event)) return;
    dragDepth.current += 1;
    if (!blocked()) setOver(true);
  }

  function onDragLeave() {
    if (dragDepth.current > 0 && --dragDepth.current === 0) setOver(false);
  }

  function onDragOver(event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = blocked() ? 'none' : 'copy';
  }

  async function onDrop(event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    reset();
    if (blocked()) return;
    const { files, items } = event.dataTransfer;
    if ([...items].some(item => item.webkitGetAsEntry?.()?.isDirectory)) {
      onNotice('Drop individual files here. Open Files to import a folder.');
      return;
    }
    const supported = [...files].filter(file => file.name.toLowerCase() !== 'skill.md' && canAttach(file.name, file.size));
    if (!supported.length) {
      onNotice('Drop a PDF or Word document up to 12 MB, or a supported text file up to 64 KB.');
      return;
    }
    const available = availableSlots();
    if (available <= 0) {
      onNotice(`Remove an attachment first. A chat can have up to ${selectionLimits.files} files.`);
      return;
    }
    const revision = routeRevision.current;
    const droppedCount = files.length;
    upload.current = true;
    setUploading(true);
    onNotice('');
    try {
      const picked = supported.slice(0, available).map(file => ({ file, path: file.name }));
      const result = await uploadHarnessFiles(picked);
      if (revision !== routeRevision.current) return;
      if (!Array.isArray(result.attachmentIds)) throw new Error('Files were saved locally. Restart Studio to attach dropped files.');
      const added = onAttach(result.attachmentIds);
      if (added < droppedCount) onNotice(`Attached ${added} of ${droppedCount} files. Check the supported formats and the ${selectionLimits.files}-file limit.`);
    } catch (error) {
      if (revision === routeRevision.current) onNotice(error.message);
    } finally {
      upload.current = false;
      setUploading(false);
    }
  }

  return { over, uploading, upload, reset, handlers: { onDragEnter, onDragLeave, onDragOver, onDrop } };
}

export function AttachmentChips({ files, onRemove }) {
  const [names, setNames] = useState({});
  useEffect(() => {
    if (!files.length) return;
    const controller = new AbortController();
    requestJSON('/harness/files', { signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted) setNames(Object.fromEntries(items.map(file => [file.id, file.name])));
      }).catch(() => {});
    return () => controller.abort();
  }, [files]);

  if (!files.length) return null;
  return <div className="composer-skills" role="group" aria-label="Files attached to this chat">
    {files.map(id => {
      const name = names[id] || 'Selected file';
      return <button type="button" key={id} className="skill-chip composer-skill" aria-label={`Remove ${name} from this chat`}
        onClick={() => onRemove(id)}><Paperclip size={13} /><span dir="auto">{name}</span><X size={13} /></button>;
    })}
  </div>;
}

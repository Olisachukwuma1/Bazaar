import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { uploadToIPFS, computeFileHash, IPFSUploadProgress } from '../../utils/ipfs';

export interface DeliverableUploaderProps {
  /** Called when a file is successfully uploaded and hashed. */
  onUploadComplete?: (result: DeliverableUploadResult) => void;
  /** Called when the upload is cancelled or fails. */
  onUploadError?: (error: Error) => void;
  /** Maximum allowed file size in bytes. Defaults to 100 MB. */
  maxSizeBytes?: number;
  /** Allowed MIME types. Defaults to common deliverable types. */
  acceptedTypes?: string[];
  /** Optional pinning service override (e.g. "pinata", "web3storage"). */
  pinningService?: string;
  /** Disable interaction. */
  disabled?: boolean;
}

export interface DeliverableUploadResult {
  fileName: string;
  fileSize: number;
  mimeType: string;
  ipfsHash: string;
  /** keccak256 hash of the file contents, matching the on-chain hash. */
  contentHash: string;
  gatewayUrl: string;
}

type UploadStatus = 'idle' | 'validating' | 'hashing' | 'uploading' | 'success' | 'error' | 'cancelled';

const DEFAULT_MAX_SIZE = 100 * 1024 * 1024; // 100 MB
const DEFAULT_ACCEPTED_TYPES = [
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'application/octet-stream',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/markdown',
  'video/mp4',
  'audio/mpeg',
];

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export const DeliverableUploader: React.FC<DeliverableUploaderProps> = ({
  onUploadComplete,
  onUploadError,
  maxSizeBytes = DEFAULT_MAX_SIZE,
  acceptedTypes = DEFAULT_ACCEPTED_TYPES,
  pinningService,
  disabled = false,
}) => {
  const [status, setStatus] = useState<UploadStatus>('idle');
  const [progress, setProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [result, setResult] = useState<DeliverableUploadResult | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const acceptAttribute = useMemo(() => acceptedTypes.join(','), [acceptedTypes]);

  const validateFile = useCallback(
    (file: File): string | null => {
      if (file.size === 0) {
        return 'File is empty.';
      }
      if (file.size > maxSizeBytes) {
        return `File is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(maxSizeBytes)}.`;
      }
      if (acceptedTypes.length > 0) {
        const typeMatches = acceptedTypes.includes(file.type);
        const ext = getFileExtension(file.name);
        const extMatches = acceptedTypes.some((t) => {
          if (t.startsWith('.')) return t.toLowerCase() === ext;
          return false;
        });
        if (!typeMatches && !extMatches) {
          return `File type "${file.type || ext || 'unknown'}" is not allowed.`;
        }
      }
      return null;
    },
    [acceptedTypes, maxSizeBytes],
  );

  const resetState = useCallback(() => {
    setProgress(0);
    setErrorMessage(null);
    setResult(null);
  }, []);

  const startUpload = useCallback(
    async (file: File) => {
      resetState();
      setSelectedFile(file);

      const validationError = validateFile(file);
      if (validationError) {
        setStatus('error');
        setErrorMessage(validationError);
        onUploadError?.(new Error(validationError));
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        setStatus('hashing');
        const contentHash = await computeFileHash(file);

        if (controller.signal.aborted) {
          throw new DOMException('Upload cancelled', 'AbortError');
        }

        setStatus('uploading');
        setProgress(0);

        const uploadResult = await uploadToIPFS(file, {
          pinningService,
          signal: controller.signal,
          onProgress: (p: IPFSUploadProgress) => {
            if (!mountedRef.current) return;
            setProgress(Math.min(100, Math.max(0, Math.round(p.percent ?? 0))));
          },
        });

        if (controller.signal.aborted) {
          throw new DOMException('Upload cancelled', 'AbortError');
        }

        const finalResult: DeliverableUploadResult = {
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
          ipfsHash: uploadResult.hash,
          contentHash,
          gatewayUrl: uploadResult.gatewayUrl,
        };

        if (!mountedRef.current) return;
        setProgress(100);
        setResult(finalResult);
        setStatus('success');
        onUploadComplete?.(finalResult);
      } catch (err) {
        if (!mountedRef.current) return;
        const isAbort =
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err as { name?: string })?.name === 'AbortError';

        if (isAbort) {
          setStatus('cancelled');
          setErrorMessage('Upload cancelled.');
        } else {
          const message = err instanceof Error ? err.message : 'Upload failed.';
          setStatus('error');
          setErrorMessage(message);
          onUploadError?.(err instanceof Error ? err : new Error(message));
        }
      } finally {
        abortControllerRef.current = null;
      }
    },
    [onUploadComplete, onUploadError, pinningService, resetState, validateFile],
  );

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleRetry = useCallback(() => {
    if (selectedFile) {
      void startUpload(selectedFile);
    }
  }, [selectedFile, startUpload]);

  const handleReset = useCallback(() => {
    abortControllerRef.current?.abort();
    setSelectedFile(null);
    setStatus('idle');
    resetState();
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [resetState]);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (disabled || !files || files.length === 0) return;
      const file = files[0];
      void startUpload(file);
    },
    [disabled, startUpload],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (disabled) return;
      handleFiles(e.dataTransfer.files);
    },
    [disabled, handleFiles],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled) return;
      setIsDragging(true);
    },
    [disabled],
  );

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      handleFiles(e.target.files);
    },
    [handleFiles],
  );

  const handleBrowseClick = useCallback(() => {
    if (disabled) return;
    fileInputRef.current?.click();
  }, [disabled]);

  const isBusy = status === 'hashing' || status === 'uploading';
  const canRetry = (status === 'error' || status === 'cancelled') && !!selectedFile;

  return (
    <div className="deliverable-uploader">
      <div
        className={`deliverable-uploader__dropzone${isDragging ? ' deliverable-uploader__dropzone--dragging' : ''}${
          disabled ? ' deliverable-uploader__dropzone--disabled' : ''
        }`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={handleBrowseClick}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleBrowseClick();
          }
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={acceptAttribute}
          onChange={handleInputChange}
          style={{ display: 'none' }}
          disabled={disabled || isBusy}
        />
        <p className="deliverable-uploader__prompt">
          {isDragging ? 'Drop file to upload' : 'Drag & drop a file here, or click to browse'}
        </p>
        <p className="deliverable-uploader__limits">
          Max size: {formatBytes(maxSizeBytes)} · Allowed types: {acceptedTypes.join(', ')}
        </p>
      </div>

      {selectedFile && (
        <div className="deliverable-uploader__file">
          <span className="deliverable-uploader__file-name">{selectedFile.name}</span>
          <span className="deliverable-uploader__file-size">{formatBytes(selectedFile.size)}</span>
        </div>
      )}

      {(status === 'hashing' || status === 'uploading') && (
        <div className="deliverable-uploader__progress">
          <div className="deliverable-uploader__progress-label">
            {status === 'hashing' ? 'Computing hash…' : `Uploading… ${progress}%`}
          </div>
          <div
            className="deliverable-uploader__progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={status === 'hashing' ? 0 : progress}
          >
            <div
              className="deliverable-uploader__progress-fill"
              style={{ width: `${status === 'hashing' ? 5 : progress}%` }}
            />
          </div>
          <button
            type="button"
            className="deliverable-uploader__cancel"
            onClick={handleCancel}
          >
            Cancel
          </button>
        </div>
      )}

      {status === 'success' && result && (
        <div className="deliverable-uploader__success">
          <p>Upload complete</p>
          <dl className="deliverable-uploader__details">
            <dt>IPFS Hash</dt>
            <dd>
              <code>{result.ipfsHash}</code>
            </dd>
            <dt>Content Hash (on-chain)</dt>
            <dd>
              <code>{result.contentHash}</code>
            </dd>
            <dt>Gateway URL</dt>
            <dd>
              <a href={result.gatewayUrl} target="_blank" rel="noopener noreferrer">
                {result.gatewayUrl}
              </a>
            </dd>
          </dl>
          <button type="button" className="deliverable-uploader__reset" onClick={handleReset}>
            Upload another file
          </button>
        </div>
      )}

      {(status === 'error' || status === 'cancelled') && (
        <div className="deliverable-uploader__error" role="alert">
          <p>{errorMessage ?? 'Upload failed.'}</p>
          <div className="deliverable-uploader__actions">
            {canRetry && (
              <button type="button" className="deliverable-uploader__retry" onClick={handleRetry}>
                Retry
              </button>
            )}
            <button type="button" className="deliverable-uploader__reset" onClick={handleReset}>
              Choose another file
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeliverableUploader;
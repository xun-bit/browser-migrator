import React from 'react';
import { FolderOpen, RotateCcw, Trash2, X } from 'lucide-react';
import type { BackupRecord } from '../../shared/types';

interface Props {
  backups: BackupRecord[];
  onClose: () => void;
  onRestore: (backupId: string) => Promise<void>;
  onDelete: (backupId: string) => Promise<void>;
  onOpenFolder: (path: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupModal: React.FC<Props> = ({
  backups,
  onClose,
  onRestore,
  onDelete,
  onOpenFolder,
}) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <strong style={{ fontSize: 15 }}>备份与一键回滚管理</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              回滚前请确保目标浏览器已关闭
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {backups.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--text-muted)' }}>
              暂无历史备份快照
            </div>
          ) : (
            backups.map((b) => (
              <div key={b.id} className="log-item" style={{ flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                  <strong>
                    {b.targetBrowserId.toUpperCase()} · {b.targetProfileDir}
                  </strong>
                  <span className="badge badge-info">{formatSize(b.sizeBytes)}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  创建时间：{new Date(b.createdAt).toLocaleString()} · 包含 {b.files.length} 个文件/目录
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button className="btn btn-primary btn-sm" onClick={() => onRestore(b.id)}>
                    <RotateCcw size={13} />
                    一键恢复此快照
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => onOpenFolder(b.backupPath)}
                  >
                    <FolderOpen size={13} />
                    打开备份目录
                  </button>
                  <button className="btn btn-danger btn-sm" onClick={() => onDelete(b.id)}>
                    <Trash2 size={13} />
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

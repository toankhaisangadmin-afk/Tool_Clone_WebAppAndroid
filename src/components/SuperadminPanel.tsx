import React, { useState } from 'react';
import {
  Bell,
  Check,
  Download,
  Mail,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  approveUserAccessRequest,
  grantDownloadPermission,
  markAdminNotificationRead,
  rejectUserAccessRequest,
  revokeAndDeleteGrant,
  SUPERADMIN_EMAIL,
  toggleDownloadGrantActive,
  type AccessRequestRecord,
  type AdminNotificationRecord,
  type ClonePackageRecord,
  type DownloadGrantRecord,
} from '../lib/firebase';

interface SuperadminPanelProps {
  grants: DownloadGrantRecord[];
  requests: AccessRequestRecord[];
  notifications: AdminNotificationRecord[];
  backendPackages: ClonePackageRecord[];
  onDownloadBackendPackageById: (packageId: string, slug: string) => Promise<void>;
}

export const SuperadminPanel: React.FC<SuperadminPanelProps> = ({
  grants,
  requests,
  notifications,
  backendPackages,
  onDownloadBackendPackageById,
}) => {
  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setActionError(null);
    setActionMessage(null);
    setBusyAction('grant-add');
    try {
      await grantDownloadPermission(newEmail, newNote);
      setActionMessage(`Đã cấp quyền tải gói cài đặt cho ${newEmail.trim().toLowerCase()}.`);
      setNewEmail('');
      setNewNote('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể cấp quyền.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = async (req: AccessRequestRecord) => {
    setBusyAction(req.id);
    setActionError(null);
    try {
      await approveUserAccessRequest(req);
      setActionMessage(`Đã duyệt quyền tải cho ${req.email}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể duyệt yêu cầu.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReject = async (req: AccessRequestRecord) => {
    setBusyAction(req.id);
    setActionError(null);
    try {
      await rejectUserAccessRequest(req.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể từ chối yêu cầu.');
    } finally {
      setBusyAction(null);
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;
  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h2 className="font-display text-lg font-semibold">
                Bảng điều khiển Superadmin
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Quản trị viên tối cao: <span className="font-mono text-slate-800 dark:text-slate-200">{SUPERADMIN_EMAIL}</span> · Chỉ những Gmail được bạn cấp phép mới có thể tải gói cài đặt từ backend.
            </p>
          </div>

          <div className="flex items-center gap-6 text-xs text-slate-600 tabular-nums dark:text-slate-300">
            <div>
              <span className="text-slate-400">Thông báo mới: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{unreadCount}</strong>
            </div>
            <div>
              <span className="text-slate-400">Chờ duyệt: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{pendingRequests.length}</strong>
            </div>
            <div>
              <span className="text-slate-400">Gmail được cấp phép: </span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                {grants.filter((g) => g.active).length}
              </strong>
            </div>
          </div>
        </div>

        {actionMessage && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
            {actionMessage}
          </div>
        )}
        {actionError && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {actionError}
          </div>
        )}
      </section>

      {/* 1. Grant Download Permission Form + Grants Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Cấp phép Gmail tải gói cài đặt
          </h3>
        </div>

        <form onSubmit={handleGrantSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Nhập địa chỉ Gmail cần cấp quyền (ví dụ: dev@gmail.com)"
            className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Ghi chú (tuỳ chọn)"
            className="h-10 sm:w-56 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={busyAction === 'grant-add'}
            className="h-10 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busyAction === 'grant-add' ? 'Đang lưu...' : 'Cấp quyền tải'}
          </button>
        </form>

        <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-4 dark:border-slate-800">
          {grants.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chưa có tài khoản Gmail phụ nào được cấp quyền. Hiện tại chỉ Superadmin ({SUPERADMIN_EMAIL}) được phép tải xuống.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Email được cấp phép</th>
                  <th className="py-2.5 pr-4 font-medium">Trạng thái</th>
                  <th className="py-2.5 pr-4 font-medium">Ghi chú</th>
                  <th className="py-2.5 text-right font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {grants.map((grant) => (
                  <tr key={grant.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-900 dark:text-slate-100">
                      {grant.email}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={
                          grant.active
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : 'font-medium text-amber-600 dark:text-amber-400'
                        }
                      >
                        {grant.active ? 'Đang kích hoạt' : 'Đã tạm khóa'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">
                      {grant.note || '—'}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void toggleDownloadGrantActive(grant.id, !grant.active)}
                        className="mr-2 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                      >
                        {grant.active ? 'Tạm khóa' : 'Mở lại'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void revokeAndDeleteGrant(grant.id)}
                        aria-label={`Thu hồi quyền của ${grant.email}`}
                        className="inline-flex items-center rounded border border-red-200 px-2 py-1 text-[11px] text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* 2. Pending Access Requests */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Yêu cầu xin cấp quyền từ người dùng Gmail ({requests.length})
          </h3>
        </div>

        {requests.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Chưa có yêu cầu xin cấp quyền tải nào.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {requests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {req.displayName}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {req.email}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span
                      className={
                        req.status === 'approved'
                          ? 'font-medium text-emerald-600'
                          : req.status === 'rejected'
                          ? 'font-medium text-red-600'
                          : 'font-medium text-amber-600'
                      }
                    >
                      {req.status === 'approved'
                        ? 'Đã duyệt'
                        : req.status === 'rejected'
                        ? 'Đã từ chối'
                        : 'Đang chờ duyệt'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {req.reason}
                  </p>
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction === req.id}
                      onClick={() => void handleApprove(req)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Cấp phép</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === req.id}
                      onClick={() => void handleReject(req)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Từ chối</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Superadmin Email Notifications & Backend Packages */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Báo cáo gói cài đặt hoàn tất gửi về {SUPERADMIN_EMAIL}
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {backendPackages.length} gói lưu ở backend
          </span>
        </div>

        {notifications.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Chưa có thông báo gói hoàn tất nào. Khi một dự án được clone xong, hệ thống sẽ tự động lưu gói ở backend và báo về {SUPERADMIN_EMAIL}.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {!item.read && (
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        Mới ·
                      </span>
                    )}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.packageTitle}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {item.createdByEmail}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <Mail className="h-3 w-3" />
                      {item.emailStatus === 'sent'
                        ? 'Đã gửi Gmail'
                        : item.emailStatus === 'failed'
                        ? 'Lỗi gửi Gmail'
                        : 'Đã ghi nhận hộp thư'}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.emailDetail}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void onDownloadBackendPackageById(item.packageId, item.moduleSlug)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Tải gói</span>
                  </button>
                  {!item.read && (
                    <button
                      type="button"
                      onClick={() => void markAdminNotificationRead(item.id)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300"
                    >
                      Đánh dấu đã đọc
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

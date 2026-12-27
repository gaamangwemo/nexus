import { useState, useEffect } from 'react';
import { Flag, CheckCircle, XCircle, Clock, AlertTriangle, User, Calendar, MessageCircle } from 'lucide-react';
import axios from 'axios';
import { useToast, ToastContainer } from '../components/Toast';

interface Report {
  id: number;
  reporter_id: number;
  reported_user_id: number;
  exchange_id: number | null;
  reason: string;
  description: string | null;
  status: 'pending' | 'under_review' | 'resolved' | 'dismissed';
  admin_notes: string | null;
  reviewed_by: number | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  reporter_name: string;
  reporter_email: string;
  reporter_student_id: string;
  reported_user_name: string;
  reported_user_email: string;
  reported_user_student_id: string;
  reviewer_name: string | null;
  skill_offered_title: string | null;
  skill_requested_title: string | null;
  exchange_status?: string | null;
  exchange_total_credits?: string | number | null;
  exchange_escrow_credits?: string | number | null;
  exchange_session_count?: number | null;
  exchange_created_at?: string | null;
  exchange_learner_name?: string | null;
  exchange_instructor_name?: string | null;
  exchange_completed_sessions?: string | number | null;
  exchange_paid_to_instructor?: string | number | null;
  exchange_refunded_to_learner?: string | number | null;
}

export const AdminUserReports: React.FC = () => {
  const { toasts, success, error, removeToast } = useToast();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [messageRecipient, setMessageRecipient] = useState<{ id: string; name: string; type: 'reporter' | 'reported' } | null>(null);
  const [messageContent, setMessageContent] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [messageLog, setMessageLog] = useState<Array<{ timestamp: string; recipient: string; message: string; admin: string }>>([]);

  useEffect(() => {
    loadReports();
  }, [filterStatus]);

  const loadReports = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('adminToken');
      const url = filterStatus === 'all' 
        ? '/admin/reports' 
        : `/admin/reports?status=${filterStatus}`;
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      setReports(response.data);
    } catch (error) {
      console.error('Error loading reports:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateReportStatus = async (reportId: number, status: string) => {
    try {
      setIsUpdating(true);
      const token = localStorage.getItem('adminToken');
      await axios.put(`/admin/reports/${reportId}/status`, {
        status,
        adminNotes: adminNotes || null
      }, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      // Reload reports
      await loadReports();
      
      setShowDetailModal(false);
      setSelectedReport(null);
      setAdminNotes('');
      success('Report status updated successfully');
    } catch (err) {
      console.error('Error updating report status:', err);
      error('Failed to update report status');
    } finally {
      setIsUpdating(false);
    }
  };

  const loadMessageLog = async (reportId: number) => {
    try {
      const token = localStorage.getItem('adminToken');
      const response = await axios.get(`/admin/reports/${reportId}/messages`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      setMessageLog(response.data);
    } catch (err) {
      console.error('Error loading message log:', err);
      setMessageLog([]);
    }
  };

  const [exchangeAction, setExchangeAction] = useState<null | 'learner' | 'instructor' | 'terminate'>(null);
  const [exchangeActionReason, setExchangeActionReason] = useState('');
  const [exchangeActionBusy, setExchangeActionBusy] = useState(false);

  // Escrow actions tied to the REPORT'S exchange, so the admin can't
  // accidentally act on a different exchange between the same users.
  const runExchangeAction = async () => {
    if (!selectedReport?.exchange_id || !exchangeAction) return;
    try {
      setExchangeActionBusy(true);
      const token = localStorage.getItem('adminToken');
      const headers = { 'Authorization': `Bearer ${token}` };
      const reason = exchangeActionReason.trim() || `Report #${selectedReport.id}: ${selectedReport.reason}`;
      if (exchangeAction === 'terminate') {
        await axios.post(`/admin/sessions/${selectedReport.exchange_id}/terminate`, { reason }, { headers });
        success(`Exchange #${selectedReport.exchange_id} terminated`);
      } else {
        const res = await axios.post(
          `/admin/sessions/${selectedReport.exchange_id}/resolve-escrow`,
          { recipient: exchangeAction, reason },
          { headers }
        );
        success(`${Number(res.data.credits).toFixed(3)} credits ${exchangeAction === 'learner' ? 'refunded to learner' : 'released to instructor'}`);
      }
      setExchangeAction(null);
      setExchangeActionReason('');
      // Refresh so the panel shows the new escrow / status
      const token2 = localStorage.getItem('adminToken');
      const url = filterStatus === 'all' ? '/admin/reports' : `/admin/reports?status=${filterStatus}`;
      const fresh = await axios.get(url, { headers: { 'Authorization': `Bearer ${token2}` } });
      setReports(fresh.data);
      const updated = (fresh.data as Report[]).find(r => r.id === selectedReport.id);
      if (updated) setSelectedReport(updated);
    } catch (err: any) {
      error(err?.response?.data?.message || 'Action failed');
    } finally {
      setExchangeActionBusy(false);
    }
  };

  const viewReportDetails = (report: Report) => {
    setExchangeAction(null);
    setExchangeActionReason('');
    setSelectedReport(report);
    setAdminNotes(report.admin_notes || '');
    loadMessageLog(report.id);
    setShowDetailModal(true);
  };

  const openMessageModal = (userId: string, userName: string, type: 'reporter' | 'reported') => {
    setMessageRecipient({ id: userId, name: userName, type });
    setMessageContent('');
    setShowMessageModal(true);
  };

  const sendAdminMessage = async () => {
    if (!messageRecipient || !messageContent.trim()) {
      error('Please enter a message');
      return;
    }

    try {
      setIsSendingMessage(true);
      const token = localStorage.getItem('adminToken');
      await axios.post('/admin/send-message', {
        recipientId: messageRecipient.id,
        message: messageContent.trim(),
        reportId: selectedReport?.id
      }, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      success(`Message sent to ${messageRecipient.name}`);
      
      // Reload message log to show the new message
      if (selectedReport) {
        await loadMessageLog(selectedReport.id);
      }
      
      setShowMessageModal(false);
      setMessageRecipient(null);
      setMessageContent('');
    } catch (err) {
      console.error('Error sending message:', err);
      error('Failed to send message');
    } finally {
      setIsSendingMessage(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const styles = {
      pending: { bg: 'var(--warning-100)', color: 'var(--warning-700)', icon: Clock },
      resolved: { bg: 'var(--success-100)', color: 'var(--success-700)', icon: CheckCircle },
      dismissed: { bg: 'var(--gray-100)', color: 'var(--gray-700)', icon: XCircle }
    };

    const style = styles[status as keyof typeof styles] || styles.pending;
    const Icon = style.icon;

    return (
      <span 
        className="px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1"
        style={{ background: style.bg, color: style.color }}
      >
        <Icon className="w-3 h-3" />
        {status.replace('_', ' ').toUpperCase()}
      </span>
    );
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  return (
    <div style={{ background: 'var(--green-50)', minHeight: '100vh' }}>
      <ToastContainer toasts={toasts} onRemove={removeToast} />
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2" style={{ color: 'var(--green-900)' }}>
            User Reports Management
          </h1>
          <p style={{ color: 'var(--gray-600)' }}>
            Review and manage user misconduct reports
          </p>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-2 mb-6">
          {['all', 'pending', 'resolved', 'dismissed'].map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className="px-4 py-2 rounded-lg font-medium text-sm transition-all"
              style={{
                background: filterStatus === status ? 'var(--green-800)' : 'var(--white)',
                color: filterStatus === status ? 'var(--white)' : 'var(--gray-700)',
                border: `1px solid ${filterStatus === status ? 'var(--green-800)' : 'var(--gray-200)'}`
              }}
            >
              {status === 'all' ? 'All Reports' : status.replace('_', ' ').toUpperCase()}
            </button>
          ))}
        </div>

        {/* Reports Table */}
        <div 
          className="rounded-lg overflow-hidden"
          style={{ 
            background: 'var(--white)',
            border: '1px solid var(--gray-200)'
          }}
        >
          {loading ? (
            <div className="p-12 text-center">
              <p style={{ color: 'var(--gray-600)' }}>Loading reports...</p>
            </div>
          ) : reports.length === 0 ? (
            <div className="p-12 text-center">
              <Flag className="w-12 h-12 mx-auto mb-4" style={{ color: 'var(--gray-400)' }} />
              <p className="text-lg font-medium mb-2" style={{ color: 'var(--gray-900)' }}>
                No reports found
              </p>
              <p style={{ color: 'var(--gray-600)' }}>
                {filterStatus === 'all' 
                  ? 'No user reports have been submitted yet'
                  : `No ${filterStatus.replace('_', ' ')} reports`}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead style={{ background: 'var(--gray-50)', borderBottom: '1px solid var(--gray-200)' }}>
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium" style={{ color: 'var(--gray-700)' }}>
                      REPORTED USER
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium" style={{ color: 'var(--gray-700)' }}>
                      REPORTER
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium" style={{ color: 'var(--gray-700)' }}>
                      REASON
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium" style={{ color: 'var(--gray-700)' }}>
                      DATE
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium" style={{ color: 'var(--gray-700)' }}>
                      ACTIONS
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((report) => (
                    <tr 
                      key={report.id}
                      style={{ borderBottom: '1px solid var(--gray-100)' }}
                      className="hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div 
                            className="w-10 h-10 rounded-full flex items-center justify-center"
                            style={{ background: 'var(--danger-100)', color: 'var(--danger-700)' }}
                          >
                            <User className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="font-medium" style={{ color: 'var(--gray-900)' }}>
                              {report.reported_user_name}
                            </p>
                            <p className="text-xs" style={{ color: 'var(--gray-500)' }}>
                              {report.reported_user_student_id}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div>
                          <p className="text-sm" style={{ color: 'var(--gray-900)' }}>
                            {report.reporter_name}
                          </p>
                          <p className="text-xs" style={{ color: 'var(--gray-500)' }}>
                            {report.reporter_student_id}
                          </p>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 mt-0.5" style={{ color: 'var(--warning-600)' }} />
                          <span className="text-sm" style={{ color: 'var(--gray-900)' }}>
                            {report.reason}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4" style={{ color: 'var(--gray-400)' }} />
                          <span className="text-sm" style={{ color: 'var(--gray-600)' }}>
                            {formatDate(report.created_at)}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <button
                          onClick={() => viewReportDetails(report)}
                          className="px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                          style={{
                            background: 'var(--green-800)',
                            color: 'var(--white)'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--green-700)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'var(--green-800)'}
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Report Detail Modal */}
      {showDetailModal && selectedReport && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div 
            className="rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            style={{ background: 'var(--white)' }}
          >
            {/* Modal Header */}
            <div 
              className="p-6"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Flag className="w-8 h-8" style={{ color: 'var(--green-800)' }} />
                  <div>
                    <h2 className="text-xl font-bold" style={{ color: 'var(--gray-900)' }}>
                      Report Details
                    </h2>
                    <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                      Report ID: #{selectedReport.id}
                    </p>
                  </div>
                </div>
                {getStatusBadge(selectedReport.status)}
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-6">
              {/* Reported User Info */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--gray-700)' }}>
                    REPORTED USER
                  </h3>
                  <button
                    onClick={() => openMessageModal(
                      String(selectedReport.reported_user_id),
                      selectedReport.reported_user_name,
                      'reported'
                    )}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                    style={{
                      background: 'var(--green-800)',
                      color: 'var(--white)',
                      border: 'none'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--green-700)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'var(--green-800)';
                    }}
                  >
                    <MessageCircle className="w-4 h-4" />
                    Contact
                  </button>
                </div>
                <div 
                  className="p-4 rounded-lg"
                  style={{ background: 'var(--danger-50)', border: '1px solid var(--danger-200)' }}
                >
                  <p className="font-medium mb-1" style={{ color: 'var(--gray-900)' }}>
                    {selectedReport.reported_user_name}
                  </p>
                  <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                    Student ID: {selectedReport.reported_user_student_id}
                  </p>
                  <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                    Email: {selectedReport.reported_user_email}
                  </p>
                </div>
              </div>

              {/* Reporter Info */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--gray-700)' }}>
                    REPORTER
                  </h3>
                  <button
                    onClick={() => openMessageModal(
                      String(selectedReport.reporter_id),
                      selectedReport.reporter_name,
                      'reporter'
                    )}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                    style={{
                      background: 'var(--green-800)',
                      color: 'var(--white)',
                      border: 'none'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--green-700)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'var(--green-800)';
                    }}
                  >
                    <MessageCircle className="w-4 h-4" />
                    Contact
                  </button>
                </div>
                <div 
                  className="p-4 rounded-lg"
                  style={{ background: 'var(--gray-50)', border: '1px solid var(--gray-200)' }}
                >
                  <p className="font-medium mb-1" style={{ color: 'var(--gray-900)' }}>
                    {selectedReport.reporter_name}
                  </p>
                  <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                    Student ID: {selectedReport.reporter_student_id}
                  </p>
                  <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                    Email: {selectedReport.reporter_email}
                  </p>
                </div>
              </div>

              {/* Report Details */}
              <div>
                <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--gray-700)' }}>
                  REPORT DETAILS
                </h3>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: 'var(--gray-600)' }}>
                      Reason
                    </p>
                    <p className="font-medium" style={{ color: 'var(--gray-900)' }}>
                      {selectedReport.reason}
                    </p>
                  </div>
                  {selectedReport.description && (
                    <div>
                      <p className="text-xs font-medium mb-1" style={{ color: 'var(--gray-600)' }}>
                        Description
                      </p>
                      <p style={{ color: 'var(--gray-700)' }}>
                        {selectedReport.description}
                      </p>
                    </div>
                  )}
                  {selectedReport.exchange_id && (() => {
                    const total = Number(selectedReport.exchange_total_credits) || 0;
                    const escrow = Number(selectedReport.exchange_escrow_credits) || 0;
                    const paid = Number(selectedReport.exchange_paid_to_instructor) || 0;
                    const refunded = Number(selectedReport.exchange_refunded_to_learner) || 0;
                    const done = Number(selectedReport.exchange_completed_sessions) || 0;
                    const sessionsTotal = Number(selectedReport.exchange_session_count) || 0;
                    const status = selectedReport.exchange_status || 'unknown';
                    const open = status === 'accepted' || status === 'in_progress';
                    return (
                      <div>
                        <p className="text-xs font-medium mb-1" style={{ color: 'var(--gray-600)' }}>
                          Related Exchange
                        </p>
                        <div className="rounded-lg p-3" style={{ background: 'var(--gray-50)', border: '1px solid var(--gray-200)' }}>
                          <p className="font-medium" style={{ color: 'var(--gray-800)' }}>
                            Exchange #{selectedReport.exchange_id}
                            {selectedReport.skill_offered_title && <span> · {selectedReport.skill_offered_title}</span>}
                            <span className="ml-2 text-xs px-2 py-0.5 rounded" style={{ background: open ? 'var(--green-100)' : '#fee2e2', color: open ? 'var(--green-800)' : '#991b1b' }}>
                              {status}
                            </span>
                          </p>
                          <p className="text-xs mt-1" style={{ color: 'var(--gray-600)' }}>
                            Learner: {selectedReport.exchange_learner_name} · Instructor: {selectedReport.exchange_instructor_name}
                            {selectedReport.exchange_created_at && <> · Started {new Date(selectedReport.exchange_created_at).toLocaleDateString()}</>}
                          </p>
                          <div className="grid grid-cols-4 gap-2 mt-3 text-sm">
                            <div><div className="text-xs" style={{ color: 'var(--gray-500)' }}>Sessions</div><div className="font-semibold">{done} / {sessionsTotal}</div></div>
                            <div><div className="text-xs" style={{ color: 'var(--gray-500)' }}>Total</div><div className="font-semibold">{total.toFixed(3)}</div></div>
                            <div><div className="text-xs" style={{ color: 'var(--gray-500)' }}>Paid to instructor</div><div className="font-semibold" style={{ color: 'var(--green-700)' }}>{paid.toFixed(3)}</div></div>
                            <div><div className="text-xs" style={{ color: 'var(--gray-500)' }}>Remaining in escrow</div><div className="font-semibold" style={{ color: '#b45309' }}>{escrow.toFixed(3)}</div></div>
                          </div>
                          {refunded > 0 && (
                            <p className="text-xs mt-2" style={{ color: '#991b1b' }}>{refunded.toFixed(3)} already refunded to learner</p>
                          )}

                          {exchangeAction ? (
                            <div className="mt-3 pt-3" style={{ borderTop: '1px dashed var(--gray-300)' }}>
                              <p className="text-sm font-medium mb-2" style={{ color: 'var(--gray-800)' }}>
                                {exchangeAction === 'learner' && `Refund the remaining ${escrow.toFixed(3)} credits to ${selectedReport.exchange_learner_name}? The ${paid.toFixed(3)} already earned stays with the instructor. This also closes the exchange.`}
                                {exchangeAction === 'instructor' && `Release the remaining ${escrow.toFixed(3)} credits to ${selectedReport.exchange_instructor_name}? This also closes the exchange.`}
                                {exchangeAction === 'terminate' && `Terminate exchange #${selectedReport.exchange_id}? Escrow (${escrow.toFixed(3)}) is not moved.`}
                              </p>
                              <input
                                value={exchangeActionReason}
                                onChange={(e) => setExchangeActionReason(e.target.value)}
                                placeholder="Reason (optional, shown to both users)"
                                className="w-full px-3 py-2 rounded-lg text-sm mb-2"
                                style={{ border: '1px solid var(--gray-300)' }}
                              />
                              <div className="flex gap-2 justify-end">
                                <button type="button" onClick={() => setExchangeAction(null)} disabled={exchangeActionBusy} className="px-3 py-1.5 rounded-md text-xs font-semibold" style={{ background: 'var(--gray-100)', color: 'var(--gray-700)' }}>Cancel</button>
                                <button type="button" onClick={runExchangeAction} disabled={exchangeActionBusy} className="px-3 py-1.5 rounded-md text-xs font-semibold disabled:opacity-50" style={{ background: exchangeAction === 'terminate' ? '#991b1b' : 'var(--green-800)', color: 'white' }}>
                                  {exchangeActionBusy ? 'Working...' : 'Confirm'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            (escrow > 0 || open) && (
                              <div className="mt-3 pt-3 flex flex-wrap gap-2" style={{ borderTop: '1px dashed var(--gray-300)' }}>
                                {escrow > 0 && (
                                  <>
                                    <button type="button" onClick={() => setExchangeAction('learner')} className="px-3 py-1.5 rounded-md text-xs font-semibold" style={{ background: 'white', color: 'var(--green-800)', border: '1px solid var(--green-500)' }}>
                                      Refund remaining {escrow.toFixed(3)} to learner
                                    </button>
                                    <button type="button" onClick={() => setExchangeAction('instructor')} className="px-3 py-1.5 rounded-md text-xs font-semibold" style={{ background: 'var(--green-800)', color: 'white' }}>
                                      Release remaining {escrow.toFixed(3)} to instructor
                                    </button>
                                  </>
                                )}
                                {open && (
                                  <button type="button" onClick={() => setExchangeAction('terminate')} className="px-3 py-1.5 rounded-md text-xs font-semibold" style={{ background: '#fef2f2', color: '#991b1b', border: '1px solid #fca5a5' }}>
                                    Terminate exchange
                                  </button>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  <div>
                    <p className="text-xs font-medium mb-1" style={{ color: 'var(--gray-600)' }}>
                      Submitted
                    </p>
                    <p style={{ color: 'var(--gray-700)' }}>
                      {formatDate(selectedReport.created_at)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Message Log - Always visible */}
              <div>
                <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--gray-700)' }}>
                  ADMIN COMMUNICATION LOG
                </h3>
                {messageLog.length > 0 ? (
                  <div className="space-y-3">
                    {messageLog.map((log, index) => (
                      <div 
                        key={index}
                        className="p-3 rounded-lg"
                        style={{ background: 'var(--green-50)', border: '1px solid var(--green-200)' }}
                      >
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <MessageCircle className="w-4 h-4" style={{ color: 'var(--green-700)' }} />
                            <span className="text-xs font-medium" style={{ color: 'var(--green-700)' }}>
                              Message to {log.recipient}
                            </span>
                          </div>
                          <span className="text-xs" style={{ color: 'var(--gray-500)' }}>
                            {new Date(log.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm" style={{ color: 'var(--gray-700)' }}>
                          {log.message}
                        </p>
                        <p className="text-xs mt-1" style={{ color: 'var(--gray-500)' }}>
                          Sent by: {log.admin}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div 
                    className="p-4 rounded-lg text-center"
                    style={{ background: 'var(--gray-50)', border: '1px solid var(--gray-200)' }}
                  >
                    <MessageCircle className="w-8 h-8 mx-auto mb-2" style={{ color: 'var(--gray-400)' }} />
                    <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                      No messages sent yet
                    </p>
                    <p className="text-xs mt-1" style={{ color: 'var(--gray-500)' }}>
                      Use the "Contact" buttons above to send messages to users
                    </p>
                  </div>
                )}
              </div>

              {/* Review Info */}
              {selectedReport.reviewed_by && (
                <div 
                  className="p-4 rounded-lg"
                  style={{ background: 'var(--info-50)', border: '1px solid var(--info-200)' }}
                >
                  <p className="text-sm font-medium mb-1" style={{ color: 'var(--info-700)' }}>
                    Reviewed by: {selectedReport.reviewer_name}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--info-600)' }}>
                    {selectedReport.reviewed_at && formatDate(selectedReport.reviewed_at)}
                  </p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div 
              className="p-6 border-t flex gap-3 justify-end"
              style={{ borderColor: 'var(--gray-200)' }}
            >
              <button
                onClick={() => {
                  setShowDetailModal(false);
                  setSelectedReport(null);
                  setAdminNotes('');
                }}
                disabled={isUpdating}
                className="px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
                style={{
                  background: 'var(--gray-100)',
                  color: 'var(--gray-700)'
                }}
              >
                Cancel
              </button>
              
              {selectedReport.status === 'pending' && (
                <>
                  <button
                    onClick={() => updateReportStatus(selectedReport.id, 'dismissed')}
                    disabled={isUpdating}
                    className="px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
                    style={{
                      background: 'var(--green-800)',
                      color: 'var(--white)'
                    }}
                  >
                    {isUpdating ? 'Updating...' : 'Dismiss'}
                  </button>
                  <button
                    onClick={() => updateReportStatus(selectedReport.id, 'resolved')}
                    disabled={isUpdating}
                    className="px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
                    style={{
                      background: 'var(--green-800)',
                      color: 'var(--white)'
                    }}
                  >
                    {isUpdating ? 'Updating...' : 'Resolved'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin Message Modal */}
      {showMessageModal && messageRecipient && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div 
            className="rounded-2xl max-w-lg w-full"
            style={{ background: 'var(--white)' }}
          >
            {/* Modal Header */}
            <div className="p-6">
              <div className="flex items-center gap-3">
                <MessageCircle className="w-8 h-8" style={{ color: 'var(--green-800)' }} />
                <div>
                  <h2 className="text-xl font-bold" style={{ color: 'var(--gray-900)' }}>
                    Contact {messageRecipient.type === 'reporter' ? 'Reporter' : 'Reported User'}
                  </h2>
                  <p className="text-sm" style={{ color: 'var(--gray-600)' }}>
                    Send message to {messageRecipient.name}
                  </p>
                </div>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6">
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2" style={{ color: 'var(--gray-700)' }}>
                  Message
                </label>
                <textarea
                  value={messageContent}
                  onChange={(e) => setMessageContent(e.target.value)}
                  placeholder="Type your message here..."
                  rows={6}
                  className="w-full px-4 py-3 rounded-lg border focus:outline-none focus:ring-2"
                  style={{
                    borderColor: 'var(--gray-200)',
                    background: 'var(--white)',
                    color: 'var(--gray-900)',
                    resize: 'vertical'
                  }}
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-6 flex gap-3 justify-end">
              <button
                onClick={() => {
                  setShowMessageModal(false);
                  setMessageRecipient(null);
                  setMessageContent('');
                }}
                disabled={isSendingMessage}
                className="px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
                style={{
                  background: '#D1D5DB',
                  color: '#2C2C54'
                }}
              >
                Cancel
              </button>
              <button
                onClick={sendAdminMessage}
                disabled={!messageContent.trim() || isSendingMessage}
                className="px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
                style={{
                  background: messageContent.trim() && !isSendingMessage ? '#145A32' : '#D1D5DB',
                  color: '#FFFFFF'
                }}
              >
                {isSendingMessage ? 'Sending...' : 'Send Message'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminUserReports;

import { useMemo, useState } from 'react';
import { useWallet } from '../hooks/useWallet';
import { useDisputes, useResolveDispute } from '../hooks/useDisputes';
import { Dispute, DisputeStatus } from '../types/dispute';
import { formatTokenAmount, formatDeadline, isOverdue } from '../utils/format';
import { toast } from '../components/Toast';
import Modal from '../components/Modal';
import Spinner from '../components/Spinner';

const STATUS_FILTERS: Array<{ value: DisputeStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_review', label: 'In Review' },
  { value: 'resolved', label: 'Resolved' },
];

interface ResolveFormState {
  dispute: Dispute;
  agentSplit: number;
  rationale: string;
}

export default function ResolverDashboard() {
  const { address, isConnected } = useWallet();
  const { data: disputes, isLoading, error, refetch } = useDisputes();
  const resolveMutation = useResolveDispute();

  const [statusFilter, setStatusFilter] = useState<DisputeStatus | 'all'>('all');
  const [form, setForm] = useState<ResolveFormState | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [simulation, setSimulation] = useState<{
    agentAmount: string;
    clientAmount: string;
    fee: string;
  } | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isResolver = useMemo(() => {
    if (!disputes || !address) return false;
    return disputes.some(
      (d) => d.resolver?.toLowerCase() === address.toLowerCase()
    );
  }, [disputes, address]);

  const assignedDisputes = useMemo(() => {
    if (!disputes || !address) return [];
    return disputes.filter(
      (d) => d.resolver?.toLowerCase() === address.toLowerCase()
    );
  }, [disputes, address]);

  const filteredDisputes = useMemo(() => {
    if (statusFilter === 'all') return assignedDisputes;
    return assignedDisputes.filter((d) => d.status === statusFilter);
  }, [assignedDisputes, statusFilter]);

  const groupedDisputes = useMemo(() => {
    const groups: Record<string, Dispute[]> = {};
    for (const d of filteredDisputes) {
      const key = d.status;
      if (!groups[key]) groups[key] = [];
      groups[key].push(d);
    }
    return groups;
  }, [filteredDisputes]);

  const openResolveForm = (dispute: Dispute) => {
    setForm({
      dispute,
      agentSplit: 50,
      rationale: '',
    });
    setSimulation(null);
    setShowConfirm(false);
  };

  const closeResolveForm = () => {
    setForm(null);
    setShowConfirm(false);
    setSimulation(null);
  };

  const computeAmounts = (dispute: Dispute, agentSplit: number) => {
    const total = Number(dispute.amount);
    const agentAmount = (total * agentSplit) / 100;
    const clientAmount = total - agentAmount;
    const fee = total * 0.01; // 1% protocol fee placeholder
    return {
      agentAmount: formatTokenAmount(agentAmount),
      clientAmount: formatTokenAmount(clientAmount),
      fee: formatTokenAmount(fee),
    };
  };

  const handlePreview = async () => {
    if (!form) return;
    setSimulating(true);
    try {
      const amounts = computeAmounts(form.dispute, form.agentSplit);
      // Simulate via mutation preview if available
      if (resolveMutation.simulate) {
        await resolveMutation.simulate({
          disputeId: form.dispute.id,
          agentSplit: form.agentSplit,
          rationale: form.rationale,
        });
      }
      setSimulation(amounts);
      setShowConfirm(true);
    } catch (err) {
      toast.error('Simulation failed. Please try again.');
    } finally {
      setSimulating(false);
    }
  };

  const handleSubmit = async () => {
    if (!form) return;
    setSubmitting(true);
    try {
      await resolveMutation.mutateAsync({
        disputeId: form.dispute.id,
        agentSplit: form.agentSplit,
        rationale: form.rationale,
      });
      toast.success('Dispute resolved successfully.');
      closeResolveForm();
      refetch();
    } catch (err) {
      toast.error('Failed to resolve dispute.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isConnected) {
    return (
      <div className="resolver-dashboard">
        <div className="access-denied">
          <h2>Wallet Not Connected</h2>
          <p>Please connect your wallet to access the resolver dashboard.</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="resolver-dashboard">
        <Spinner label="Loading disputes..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="resolver-dashboard">
        <div className="error-state">
          <h2>Error Loading Disputes</h2>
          <p>{error.message}</p>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      </div>
    );
  }

  if (!isResolver) {
    return (
      <div className="resolver-dashboard">
        <div className="access-denied">
          <h2>Access Denied</h2>
          <p>This dashboard is only available to assigned resolvers.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="resolver-dashboard">
      <header className="resolver-dashboard__header">
        <h1>Resolver Dashboard</h1>
        <p className="resolver-dashboard__subtitle">
          Manage disputes assigned to you.
        </p>
      </header>

      <div className="resolver-dashboard__filters">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            className={`filter-btn ${statusFilter === f.value ? 'active' : ''}`}
            onClick={() => setStatusFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filteredDisputes.length === 0 ? (
        <div className="empty-state">
          <p>No disputes found for this filter.</p>
        </div>
      ) : (
        <div className="resolver-dashboard__groups">
          {Object.entries(groupedDisputes).map(([status, items]) => (
            <section key={status} className="dispute-group">
              <h2 className="dispute-group__title">
                {STATUS_FILTERS.find((f) => f.value === status)?.label ?? status}
                <span className="dispute-group__count">({items.length})</span>
              </h2>
              <ul className="dispute-list">
                {items.map((dispute) => {
                  const overdue = isOverdue(dispute.deadline);
                  return (
                    <li
                      key={dispute.id}
                      className={`dispute-card ${overdue ? 'dispute-card--overdue' : ''}`}
                    >
                      <div className="dispute-card__header">
                        <span className="dispute-card__id">#{dispute.id}</span>
                        <span
                          className={`dispute-card__status dispute-card__status--${dispute.status}`}
                        >
                          {dispute.status}
                        </span>
                      </div>
                      <div className="dispute-card__body">
                        <p className="dispute-card__title">{dispute.title}</p>
                        <p className="dispute-card__amount">
                          Amount: {formatTokenAmount(dispute.amount)}
                        </p>
                        <p
                          className={`dispute-card__deadline ${overdue ? 'overdue' : ''}`}
                        >
                          Deadline: {formatDeadline(dispute.deadline)}
                          {overdue && <span className="overdue-badge">Overdue</span>}
                        </p>
                      </div>
                      {dispute.status !== 'resolved' && (
                        <div className="dispute-card__actions">
                          <button
                            className="btn btn--primary"
                            onClick={() => openResolveForm(dispute)}
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {form && (
        <Modal
          isOpen={!!form && !showConfirm}
          onClose={closeResolveForm}
          title={`Resolve Dispute #${form.dispute.id}`}
        >
          <div className="resolve-form">
            <p className="resolve-form__summary">
              Total amount: {formatTokenAmount(form.dispute.amount)}
            </p>

            <div className="resolve-form__field">
              <label htmlFor="agent-split">
                Split: {form.agentSplit}% to agent / {100 - form.agentSplit}% to client
              </label>
              <input
                id="agent-split"
                type="range"
                min={0}
                max={100}
                step={1}
                value={form.agentSplit}
                onChange={(e) =>
                  setForm({ ...form, agentSplit: Number(e.target.value) })
                }
              />
              <div className="resolve-form__split-labels">
                <span>Agent: {form.agentSplit}%</span>
                <span>Client: {100 - form.agentSplit}%</span>
              </div>
            </div>

            <div className="resolve-form__field">
              <label htmlFor="rationale">Rationale</label>
              <textarea
                id="rationale"
                rows={4}
                placeholder="Explain your decision..."
                value={form.rationale}
                onChange={(e) => setForm({ ...form, rationale: e.target.value })}
              />
            </div>

            <div className="resolve-form__actions">
              <button className="btn" onClick={closeResolveForm}>
                Cancel
              </button>
              <button
                className="btn btn--primary"
                disabled={!form.rationale.trim() || simulating}
                onClick={handlePreview}
              >
                {simulating ? 'Simulating...' : 'Preview & Confirm'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {form && showConfirm && (
        <Modal
          isOpen={showConfirm}
          onClose={() => setShowConfirm(false)}
          title="Confirm Resolution"
        >
          <div className="resolve-confirm">
            <p>Please review the amounts before submitting:</p>
            <ul className="resolve-confirm__amounts">
              <li>
                <span>Agent receives:</span>
                <strong>{simulation?.agentAmount ?? computeAmounts(form.dispute, form.agentSplit).agentAmount}</strong>
              </li>
              <li>
                <span>Client receives:</span>
                <strong>{simulation?.clientAmount ?? computeAmounts(form.dispute, form.agentSplit).clientAmount}</strong>
              </li>
              <li>
                <span>Protocol fee:</span>
                <strong>{simulation?.fee ?? computeAmounts(form.dispute, form.agentSplit).fee}</strong>
              </li>
            </ul>
            <div className="resolve-confirm__rationale">
              <h4>Rationale</h4>
              <p>{form.rationale}</p>
            </div>
            <div className="resolve-confirm__actions">
              <button
                className="btn"
                onClick={() => setShowConfirm(false)}
                disabled={submitting}
              >
                Back
              </button>
              <button
                className="btn btn--primary"
                onClick={handleSubmit}
                disabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
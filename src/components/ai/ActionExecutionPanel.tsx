'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AIActionStatus } from '@/types/enums';
import type { AIActionItem } from '@/types/ai';

interface ActionExecutionPanelProps {
  actions: AIActionItem[];
  executionEnabled: boolean;
  busyActionId: string | null;
  onApprove: (action: AIActionItem, acknowledgeReconfirmation?: boolean) => void;
  onExecute: (action: AIActionItem) => void;
  onReject: (action: AIActionItem) => void;
  onCancel: (action: AIActionItem) => void;
}

function getStatusBadge(status: AIActionStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case AIActionStatus.DRAFT:
      return { label: 'Suggested (Draft)', classes: 'bg-slate-100 text-slate-700' };
    case AIActionStatus.AWAITING_APPROVAL:
      return { label: 'Awaiting Approval', classes: 'bg-amber-50 text-amber-800' };
    case AIActionStatus.REQUIRES_RECONFIRMATION:
      return { label: 'Reconfirmation Required', classes: 'bg-orange-100 text-orange-800' };
    case AIActionStatus.APPROVED:
      return { label: 'Approved (Ready)', classes: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' };
    case AIActionStatus.EXECUTING:
      return { label: 'Executing…', classes: 'bg-blue-50 text-blue-700' };
    case AIActionStatus.EXECUTED:
      return { label: 'Executed', classes: 'bg-emerald-50 text-emerald-700' };
    case AIActionStatus.FAILED:
      return { label: 'Failed', classes: 'bg-rose-50 text-rose-700' };
    case AIActionStatus.EXPIRED:
      return { label: 'Expired', classes: 'bg-slate-100 text-slate-500' };
    case AIActionStatus.REJECTED:
    case AIActionStatus.CANCELLED:
      return {
        label: status === AIActionStatus.REJECTED ? 'Rejected' : 'Cancelled',
        classes: 'bg-slate-100 text-slate-600',
      };
  }
}

export function ActionExecutionPanel({
  actions,
  executionEnabled,
  busyActionId,
  onApprove,
  onExecute,
  onReject,
  onCancel,
}: ActionExecutionPanelProps) {
  if (actions.length === 0) return null;

  return (
    <div className="space-y-3 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          Financial Action Proposals &amp; Execution
        </h3>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${executionEnabled
            ? 'bg-emerald-50 text-emerald-700'
            : 'bg-slate-100 text-slate-600'
            }`}
        >
          {executionEnabled ? 'Execution Enabled' : 'Execution Disabled by Policy'}
        </span>
      </div>

      {actions.map((action) => {
        const badge = getStatusBadge(action.status);
        const busy = busyActionId === action.id;
        const canApprove =
          action.status === AIActionStatus.AWAITING_APPROVAL ||
          action.status === AIActionStatus.DRAFT ||
          action.status === AIActionStatus.REQUIRES_RECONFIRMATION;
        const canExecute = action.status === AIActionStatus.APPROVED;
        const canRejectOrCancel = canApprove || canExecute;

        return (
          <div
            key={action.id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-blue-600">
                    {action.actionType.replace(/_/g, ' ')}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">v{action.version}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">{action.riskTier} RISK</span>
                </div>
                <h4 className="mt-0.5 text-sm font-semibold text-slate-900">{action.title}</h4>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.classes}`}>
                {badge.label}
              </span>
            </div>

            <p className="mt-1.5 text-xs text-slate-700">{action.summary}</p>

            {/* Before & After Summary */}
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs">
                <div className="font-medium text-slate-500">Before</div>
                <div className="mt-0.5 text-slate-800">{action.beforeSummary}</div>
              </div>
              <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-2.5 text-xs">
                <div className="font-medium text-blue-700">After</div>
                <div className="mt-0.5 text-slate-900">{action.afterSummary}</div>
              </div>
            </div>

            {/* Risk Description */}
            <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>{action.riskDescription}</span>
            </div>

            {/* Review Proposal Payload & Supporting Evidence */}
            <details className="mt-2.5 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs text-slate-700">
              <summary className="cursor-pointer font-medium text-slate-800">
                Review Proposal Details, Supporting Evidence &amp; Expiration
              </summary>
              <div className="mt-2 space-y-1.5 text-[11px]">
                <div>
                  <span className="font-medium text-slate-600">Supporting Evidence:</span>{' '}
                  Net liquid balance {action.evidenceSnapshot.currency}{' '}
                  {action.evidenceSnapshot.netLiquidBalance} (captured{' '}
                  {action.evidenceSnapshot.capturedAt.slice(0, 19).replace('T', ' ')})
                </div>
                <div>
                  <span className="font-medium text-slate-600">Expires At:</span>{' '}
                  {action.expiresAt.slice(0, 19).replace('T', ' ')}
                </div>
                <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-600">
                  {JSON.stringify(action.payload, null, 2)}
                </pre>
              </div>
            </details>

            {/* Reconfirmation Warning */}
            {action.status === AIActionStatus.REQUIRES_RECONFIRMATION && (
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                <div>
                  <div className="font-semibold">Financial State Changed</div>
                  <div>{action.reconfirmationReason}</div>
                </div>
              </div>
            )}

            {/* Failure Notice */}
            {action.status === AIActionStatus.FAILED && action.failureReason && (
              <div className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                Execution failed: {action.failureReason}
              </div>
            )}

            {/* Execution Confirmation Result */}
            {action.status === AIActionStatus.EXECUTED && (
              <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <div className="font-semibold">Backend Execution Confirmed</div>
                {action.affectedResources.length > 0 && (
                  <div className="mt-1">
                    Affected:{' '}
                    {action.affectedResources
                      .map((r) => `${r.entityType} (${r.label || r.entityId})`)
                      .join(', ')}
                  </div>
                )}
              </div>
            )}

            {/* Controls */}
            {(canApprove || canExecute || canRejectOrCancel) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {canApprove && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onApprove(
                        action,
                        action.status === AIActionStatus.REQUIRES_RECONFIRMATION
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {action.status === AIActionStatus.REQUIRES_RECONFIRMATION
                      ? 'Reconfirm & Approve'
                      : 'Approve Action'}
                  </button>
                )}

                {canExecute && (
                  <button
                    type="button"
                    disabled={busy || !executionEnabled}
                    onClick={() => onExecute(action)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {busy ? 'Executing…' : 'Execute Approved Action'}
                  </button>
                )}

                {canRejectOrCancel && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onReject(action)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onCancel(action)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Execution & State Transition History */}
            {action.stateTransitions.length > 0 && (
              <details className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                <summary className="flex cursor-pointer items-center gap-1 font-medium text-slate-700">
                  <Clock className="h-3 w-3" />
                  Lifecycle &amp; Execution History ({action.stateTransitions.length})
                </summary>
                <ul className="mt-1.5 space-y-1">
                  {action.stateTransitions.map((t, idx) => (
                    <li key={`${action.id}_st_${idx}`} className="flex flex-wrap gap-1.5">
                      <span className="font-mono text-slate-400">
                        {t.timestamp.slice(0, 19).replace('T', ' ')}
                      </span>
                      <span className="font-medium text-slate-700">
                        {t.from} → {t.to}
                      </span>
                      <span className="text-slate-500">({t.actor})</span>
                      {t.reason && <span className="text-slate-500">· {t.reason}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}

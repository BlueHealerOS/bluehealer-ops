import { useState } from 'react';
import { navigate } from '../../ui/router';
import { ConflictError } from '../graph/repo.ts';
import { deletionPreviewOrg } from '../export.ts';
import { descendantIds } from '../model/orgTree.ts';
import { ORG_TYPES } from '../schema.ts';
import { useCrm } from './crmCtx';
import { end, ErrorLine, messageOf, Pick, plural, Sheet, TextField } from './parts';
import { orgNameOf } from './viewModel';

export function OrgSheet({ onClose }: { onClose: () => void }) {
  const { data, actions, notify } = useCrm();
  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [domain, setDomain] = useState('');
  const [parent, setParent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const same = domain.trim() ? data.orgs.filter((o) => o.domain && domain.toLowerCase().includes(o.domain)) : [];
  const options = [...data.orgs].sort((a, b) => a.name.localeCompare(b.name)).map((o) => ({ value: o.id, label: o.name }));
  return (
    <Sheet title="Add organization" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(null); actions.addOrganization({ name, orgType: type, domain: domain || undefined, parentOrganizationId: parent ? Number(parent) : undefined }).then((o) => { notify(`${o.name} added.`); onClose(); navigate(`/crm/org/${o.id}`); }, (err) => setError(messageOf(err))); }}>
        <TextField label="Name" value={name} onChange={setName} data-autofocus aria-required="true" autoComplete="off" />
        <Pick label="Type" value={type} blank="Choose a type" options={ORG_TYPES} onChange={setType} />
        <TextField label="Web domain" value={domain} onChange={setDomain} hint="Optional, for example example.com. Used only to suggest duplicates." />
        <Pick label="Parent organization" value={parent} blank="None" options={options} onChange={setParent} id="org-parent-new" />
        <p className="-mt-2 text-xs text-ink-muted">Optional. Set it once for an acquisition or ownership. People at this organization then also appear on the parent organization page.</p>
        {same.length > 0 && <p role="status" className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">Same domain as {same.map((o) => orgNameOf(data.orgs, o.id)).join(', ')}. This is only a suggestion.</p>}
        <ErrorLine error={error} />
        <div className="flex gap-2"><button className="btn btn-primary" type="submit">Add organization</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Sheet>
  );
}

/** Set or clear the parent organization of an existing organization. Cycles are refused by the service. */
export function OrgParentSheet({ orgId, onClose }: { orgId: number; onClose: () => void }) {
  const { data, actions, notify, reload } = useCrm();
  const org = data.orgs.find((o) => o.id === orgId);
  const [parent, setParent] = useState(String(org?.parentOrganizationId ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!org) return <Sheet title="Parent organization" onClose={onClose}><p className="text-sm">This organization no longer exists.</p></Sheet>;
  const below = new Set(descendantIds(data.orgs, org.id));
  const options = data.orgs.filter((o) => o.id !== org.id && !below.has(o.id)).sort((a, b) => a.name.localeCompare(b.name)).map((o) => ({ value: o.id, label: o.name }));
  async function save() {
    setBusy(true); setError(null); setConflict(false);
    try { await actions.setParentOrganization(org!, parent ? Number(parent) : null); notify(end(`${org!.name} saved`)); onClose(); } catch (err) { setError(messageOf(err)); setConflict(err instanceof ConflictError); } finally { setBusy(false); }
  }
  return (
    <Sheet title={`Parent organization of ${org.name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Pick label="Parent organization" value={parent} blank="None" options={options} onChange={setParent} id="org-parent-edit" />
        <p className="text-xs text-ink-muted">Set once for an acquisition or ownership. People at {org.name} then also appear on the parent organization page.</p>
        <ErrorLine error={error} onReload={conflict ? () => { void reload().then(onClose); } : undefined} />
        <div className="flex gap-2"><button className="btn btn-primary" type="submit" disabled={busy}>Save</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Sheet>
  );
}

export function OrgDeleteSheet({ orgId, onClose }: { orgId: number; onClose: () => void }) {
  const { data, actions, notify, reload } = useCrm();
  const org = data.orgs.find((o) => o.id === orgId);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!org) return <Sheet title="Delete organization" onClose={onClose}><p className="text-sm">This organization no longer exists.</p></Sheet>;
  const pv = deletionPreviewOrg(org.id, data);
  const independent = org.name === 'Independent';
  const blocked = independent || pv.people.length > 0;
  async function submit() {
    setBusy(true); setError(null); setConflict(false);
    try { await actions.deleteOrganization(org!.id); notify(end(`${org!.name} deleted`)); onClose(); navigate('/crm/organizations'); } catch (err) { setError(messageOf(err)); setConflict(err instanceof ConflictError); } finally { setBusy(false); }
  }
  return (
    <Sheet title={`Delete ${org.name}`} onClose={onClose}>
      <div className="space-y-3">
        {independent && <p role="status" className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">Independent holds people without an organization, so it cannot be deleted.</p>}
        {!independent && pv.people.length > 0 && <p role="status" className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">{plural(pv.people.length, 'person')} still {pv.people.length === 1 ? 'belongs' : 'belong'} to {org.name}. Please move or delete them first, then delete the organization.</p>}
        <p className="text-sm">{blocked ? 'Deleting this organization would:' : 'This will:'}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm" aria-label="What will change">
          <li>delete the organization record for {org.name}</li>
          <li>remove the parent link from {plural(pv.children.length, 'child organization')}{pv.children.length ? ` (${pv.children.map((c) => c.name).join(', ')})` : ''}, which stay</li>
          <li>remove the organization link from {plural(pv.interactions.length, 'interaction')}, which stay</li>
        </ul>
        <p className="text-xs text-ink-muted">The organization goes to the SharePoint recycle bin. This cannot be undone from the app.</p>
        <ErrorLine error={error} onReload={conflict ? () => { void reload().then(onClose); } : undefined} />
        <div className="flex gap-2"><button className="btn btn-danger" disabled={busy || blocked} onClick={() => void submit()} data-autofocus>Delete organization</button><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </Sheet>
  );
}

import type { PersonDraft } from '../../domain/outreach.ts';
import { useMemo, useState } from 'react';
import { navigate } from '../../ui/router';
import { findPersonDuplicates, type PersonDuplicate } from '../model/dedupe.ts';
import { displayName, splitName } from '../model/names.ts';
import type { NewsletterStatus, Owner, Sensitivity, Stage } from '../model/types.ts';
import { CRM_PEOPLE, crmListDef, EMAIL_STATUSES, LANGUAGES, LAST_CONTACT_TYPES, TAGS, TAG_MAX, NEWSLETTER_STATUSES, OWNERS, PREFERRED_CHANNELS, RELATIONSHIP_TYPES, SPECIALTIES, STAGES, TIME_ZONES } from '../schema.ts';
import { ConflictError } from '../graph/repo.ts';
import type { NewPerson } from '../service.ts';
import { type SheetState, useCrm } from './crmCtx';
import { end, ErrorLine, messageOf, Pick, Sheet, TextArea, TextField } from './parts';

type Person = Extract<SheetState, { kind: 'person' }>['person'];

const maxOf = (column: string) => crmListDef(CRM_PEOPLE).columns.find((c) => c.name === column)?.max;
/** Single-line and multi-line text fields: person key, column name, label, optional hint. */
const LINE = {
  honorific: ['Honorific', 'Honorific', 'For example Dr. or Prof.'], middleName: ['MiddleName', 'Middle name'], suffix: ['Suffix', 'Suffix', 'For example Jr. or III'],
  goesBy: ['GoesBy', 'Goes by', 'The name used in greetings.'], degrees: ['Degrees', 'Degrees', 'For example MD, PhD'], almaMater: ['AlmaMater', 'Alma mater'],
  jobTitle: ['JobTitle', 'Job title'], workPhone: ['WorkPhone', 'Work phone'], personalPhone: ['PersonalPhone', 'Personal phone'], whatsApp: ['WhatsApp', 'WhatsApp'],
  linkedIn: ['LinkedIn', 'LinkedIn link', 'A web address.'], location: ['Location', 'Location'], birthday: ['Birthday', 'Birthday', 'MM-DD or YYYY-MM-DD. Never used to rank anyone.'],
  country: ['Country', 'Country', 'Where the person is based.'], hubPath: ['HubPath', 'Hub note path', 'For traceability only.'],
  currentCity: ['CurrentCity', 'Current city', 'Where the person is now, for travel planning.'], currentState: ['CurrentState', 'Current state'], currentCountry: ['CurrentCountry', 'Current country'],
  nextAction: ['NextAction', 'Next action', 'No amounts or terms.'],
  assistant: ['Assistant', 'Assistant', 'Name and email.'], personalContext: ['PersonalContext', 'Personal context', 'Interests only. No family, health or financial detail.'],
} as const;
const AREA = {
  alsoAffiliated: ['AlsoAffiliated', 'Also affiliated', 'One per line, as Organization (role): former, advisor, board or alum.'],
  otherEmails: ['OtherEmails', 'Other emails', 'One address per line.'], profileLinks: ['ProfileLinks', 'Profile links', 'One web address per line.'],
  shortBio: ['ShortBio', 'Short bio', 'Professional, public facts only.'], notes: ['Notes', 'Notes', 'Durable facts only. Dated events belong in Interactions.'],
  mutualConnectionsNote: ['MutualConnectionsNote', 'Mutual connections note', 'One line per connection, as Name: short note.'],
  source: ['Source', 'Source', 'How, when and through whom we met.'], mailingAddress: ['MailingAddress', 'Mailing address'],
} as const;
type LineKey = keyof typeof LINE;
type AreaKey = keyof typeof AREA;
const LINE_KEYS = Object.keys(LINE) as LineKey[];
const AREA_KEYS = Object.keys(AREA) as AreaKey[];

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <fieldset className="space-y-3 border-t border-hairline pt-3"><legend className="text-sm font-semibold">{title}</legend>{children}</fieldset>
);

/** Add person (four required fields, the rest under More) and Edit person (every field). */
export function PersonSheet({ person, organizationId, draft, onClose }: { person?: Person; organizationId?: number; draft?: PersonDraft; onClose: () => void }) {
  const { data, founder, actions, notify, reload, cfg, today } = useCrm();
  const edit = !!person;
  const hasParts = !!(person?.firstName || person?.lastName);
  const [name, setName] = useState(person?.name ?? '');
  const [first, setFirst] = useState(person?.firstName ?? draft?.firstName ?? '');
  const [last, setLast] = useState(person?.lastName ?? draft?.lastName ?? '');
  const [org, setOrg] = useState(String(person?.organizationId ?? organizationId ?? ''));
  const [rel, setRel] = useState(person?.relationshipType ?? '');
  const [owner, setOwner] = useState<Owner>(person?.owner ?? founder);
  const [email, setEmail] = useState(person?.email ?? draft?.email ?? '');
  const [importance, setImportance] = useState(String(person?.importance ?? cfg.defaultImportance));
  const [comfort, setComfort] = useState(person?.comfort ? String(person.comfort) : '');
  const [stage, setStage] = useState<Stage>(person?.stage ?? 'Active');
  const [sensitivity, setSensitivity] = useState<Sensitivity>(person?.sensitivity ?? 'Normal');
  const [agreed, setAgreed] = useState(person?.agreedCheckIn ?? '');
  const [lines, setLines] = useState<Record<LineKey, string>>(() => Object.fromEntries(LINE_KEYS.map((k) => [k, person?.[k] ?? ''])) as Record<LineKey, string>);
  const [areas, setAreas] = useState<Record<AreaKey, string>>(() => Object.fromEntries(AREA_KEYS.map((k) => [k, person?.[k] ?? ''])) as Record<AreaKey, string>);
  const [channel, setChannel] = useState(person?.preferredChannel ?? '');
  const [zone, setZone] = useState(person?.timeZone ?? '');
  const [language, setLanguage] = useState(person?.preferredLanguage ?? '');
  const [verified, setVerified] = useState(person?.lastVerified ?? '');
  const [specialty, setSpecialty] = useState<string[]>(person?.specialty ?? []);
  const [mutual, setMutual] = useState<number[]>(person?.mutualConnectionIds ?? []);
  const [tags, setTags] = useState<string[]>(person?.tags ?? []);
  const [newTag, setNewTag] = useState('');
  const [emailStatus, setEmailStatus] = useState(person?.emailStatus ?? '');
  const [lastContact, setLastContact] = useState(person?.lastContactDate ?? '');
  const [lastType, setLastType] = useState(person?.lastContactType ?? '');
  const [nextDate, setNextDate] = useState(person?.nextActionDate ?? '');
  const [status, setStatus] = useState<NewsletterStatus>(person?.newsletterStatus ?? 'not subscribed');
  const [again, setAgain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [dups, setDups] = useState<PersonDuplicate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const wasUnsubscribed = person?.newsletterStatus === 'unsubscribed';

  const independent = data.orgs.find((o) => o.name === 'Independent');
  const orgOptions = data.orgs.filter((o) => o !== independent).sort((a, b) => a.name.localeCompare(b.name)).map((o) => ({ value: o.id, label: o.name }));
  const orgId = org ? Number(org) : independent?.id;
  const personName = (id: number) => data.people.find((p) => p.id === id)?.name ?? 'Unknown';
  const otherPeople = useMemo(() => data.people.filter((p) => p.id !== person?.id && !mutual.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name)), [data.people, person?.id, mutual]);
  const built = displayName({ firstName: first, lastName: last, goesBy: lines.goesBy }) ?? name;
  const live = !edit && built.trim().length > 2 ? findPersonDuplicates({ name: built, firstName: first.trim() || undefined, lastName: last.trim() || undefined, goesBy: lines.goesBy.trim() || undefined, email, otherEmails: areas.otherEmails, organizationId: orgId }, data.people, cfg) : [];
  const suggestion = !edit && first.trim().includes(' ') && !last.trim() ? splitName(first) : undefined;
  const statusOptions = wasUnsubscribed && !again ? (['unsubscribed', 'not subscribed'] as const) : NEWSLETTER_STATUSES;

  /** Add: only what was typed. Edit: only what changed, so a save writes as little as possible. `null` clears. */
  function card(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const put = (k: string, now: string, before: string | undefined) => { const n = now.trim(); if (edit) { if (n !== (before ?? '')) out[k] = n || null; } else if (n) out[k] = n; };
    const same = (a: unknown[], b: unknown[] | undefined) => JSON.stringify(a) === JSON.stringify(b ?? []);
    for (const k of LINE_KEYS) put(k, lines[k], person?.[k]);
    for (const k of AREA_KEYS) put(k, areas[k], person?.[k]);
    put('firstName', first, person?.firstName); put('lastName', last, person?.lastName);
    put('preferredChannel', channel, person?.preferredChannel); put('timeZone', zone, person?.timeZone);
    put('preferredLanguage', language, person?.preferredLanguage); put('lastVerified', verified, person?.lastVerified);
    put('emailStatus', email.trim() ? emailStatus : '', person?.emailStatus); put('lastContactDate', lastContact, person?.lastContactDate); put('lastContactType', lastType, person?.lastContactType); put('nextActionDate', nextDate, person?.nextActionDate);
    if (edit ? !same(tags, person?.tags) : tags.length) out.tags = tags.length ? tags : edit ? null : undefined;
    if (edit ? !same(specialty, person?.specialty) : specialty.length) out.specialty = specialty.length ? specialty : edit ? null : undefined;
    if (edit ? !same(mutual, person?.mutualConnectionIds) : mutual.length) out.mutualConnectionIds = mutual.length ? mutual : edit ? null : undefined;
    if (edit ? status !== (person?.newsletterStatus ?? 'not subscribed') : true) out.newsletterStatus = status;
    return out;
  }

  async function save(allowDuplicate: boolean) {
    setBusy(true); setError(null); setConflict(false);
    try {
      if (!edit && (!first.trim() || !last.trim())) { setError('Please enter a first name and a last name.'); return; }
      if (edit) {
        const patch: Record<string, unknown> = { organizationId: org ? Number(org) : independent?.id, relationshipType: rel, owner, email: email.trim() || null, importance: Number(importance), comfort: comfort ? Number(comfort) : null, stage, sensitivity, agreedCheckIn: agreed || null, ...card() };
        if (!hasParts) patch.name = name;
        const saved = await actions.updatePerson(person, patch, { resubscribeConfirmed: again });
        notify(end(`${saved.name} saved`));
        onClose();
        return;
      }
      const input: NewPerson = { relationshipType: rel, owner, organizationId: org ? Number(org) : undefined, email: email.trim() || undefined, importance: Number(importance), comfort: comfort ? Number(comfort) : undefined, stage, sensitivity, agreedCheckIn: agreed || undefined, ...card() };
      const r = await actions.addPerson(input, { allowDuplicate });
      if (!r.person) { setDups(r.duplicates); return; }
      notify(end(`${r.person.name} added`));
      // The outreach is done, so the contact is logged against the new person. A failure here never undoes the save.
      if (draft) { try { await actions.logContact({ personIds: [r.person.id], summary: draft.taskTitle.slice(0, 200), type: 'message', direction: 'outbound', date: today }); } catch { notify('The person was added. Please log the contact by hand.'); } }
      onClose();
      navigate(`/crm/person/${r.person.id}`);
    } catch (err) { setError(messageOf(err)); setConflict(err instanceof ConflictError); } finally { setBusy(false); }
  }

  if (dups) {
    return (
      <Sheet title="Possible duplicate" onClose={onClose}>
        <div className="space-y-3">
          <p className="text-sm">A record that looks like this person already exists. Nothing has been saved.</p>
          <ul className="space-y-2" aria-label="Existing records">
            {dups.map((d) => <li key={d.id} className="card flex items-center justify-between gap-2"><span><strong>{d.name}</strong>, matched on {d.reason}</span><button type="button" className="btn" data-autofocus onClick={() => { onClose(); navigate(`/crm/person/${d.id}`); }}>Open existing</button></li>)}
          </ul>
          <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(true)}>Create anyway</button><button type="button" className="btn" onClick={() => setDups(null)}>Back</button></div>
          <ErrorLine error={error} />
        </div>
      </Sheet>
    );
  }

  const line = (k: LineKey, extra: { type?: string } = {}) => {
    const [column, label, hint] = LINE[k] as readonly [string, string, string?];
    return <TextField key={k} label={label} hint={hint} value={lines[k]} maxLength={maxOf(column)} autoComplete="off" {...extra} onChange={(v) => setLines((x) => ({ ...x, [k]: v }))} />;
  };
  const area = (k: AreaKey, rows = 3) => {
    const [column, label, hint] = AREA[k] as readonly [string, string, string?];
    return <TextArea key={k} label={label} hint={hint} rows={rows} value={areas[k]} maxLength={maxOf(column)} onChange={(v) => setAreas((x) => ({ ...x, [k]: v }))} />;
  };

  return (
    <Sheet title={edit ? `Edit ${person.name}` : 'Add person'} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        {edit && !hasParts && <TextField label="Name" value={name} onChange={setName} aria-required="true" autoComplete="off" hint="Fill in the first and last name below to build the name from them." />}
        <div className="grid grid-cols-2 gap-3">
          <TextField label="First name" value={first} onChange={setFirst} data-autofocus aria-required={!edit || hasParts ? 'true' : undefined} autoComplete="off" maxLength={maxOf('FirstName')} />
          <TextField label="Last name" value={last} onChange={setLast} aria-required={!edit || hasParts ? 'true' : undefined} autoComplete="off" maxLength={maxOf('LastName')} />
        </div>
        {suggestion && (
          <p role="status" className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">
            That looks like a full name. Use first name &ldquo;{suggestion.firstName}&rdquo; and last name &ldquo;{suggestion.lastName}&rdquo;?{' '}
            <button type="button" className="btn" onClick={() => { setFirst(suggestion.firstName ?? ''); setLast(suggestion.lastName ?? ''); setLines((x) => ({ ...x, honorific: x.honorific || suggestion.honorific || '', suffix: x.suffix || suggestion.suffix || '' })); }}>Use this split</button>
          </p>
        )}
        {live.length > 0 && <p role="status" className="rounded-control bg-amber-50 p-2 text-sm text-amber-900">Possible duplicate: {live.map((d) => `${d.name} (${d.reason})`).join(', ')}.</p>}
        <Pick label="Organization" value={org} blank="Independent (no organization)" options={orgOptions} onChange={setOrg} />
        <Pick label="Relationship type" value={rel} blank="Choose a type" options={RELATIONSHIP_TYPES} onChange={setRel} />
        <details className="rounded-control border border-hairline p-2" open={edit}>
          <summary className="cursor-pointer text-sm font-medium">More</summary>
          <div className="mt-2 space-y-4">
            <Group title="Identity">
              <div className="grid grid-cols-2 gap-3">{line('honorific')}{line('suffix')}{line('middleName')}{line('goesBy')}{line('degrees')}{line('almaMater')}</div>
            </Group>
            <Group title="Work">
              {line('jobTitle')}
              {area('alsoAffiliated')}
              {line('hubPath')}
            </Group>
            <Group title="Contact">
              <TextField label="Email" type="email" value={email} onChange={setEmail} autoComplete="off" hint="The main address." />
              <Pick label="Email status" value={emailStatus} blank="Not set" options={EMAIL_STATUSES} onChange={setEmailStatus} />
              <p className="-mt-2 text-xs text-ink-muted">A role address is a shared mailbox such as info@. It is never used to find duplicates. Ignored when there is no email.</p>
              {area('otherEmails')}
              <div className="grid grid-cols-2 gap-3">{line('workPhone')}{line('personalPhone')}{line('whatsApp')}
                <Pick label="Preferred channel" value={channel} blank="Not set" options={PREFERRED_CHANNELS} onChange={setChannel} /></div>
              {line('linkedIn')}
              {area('profileLinks')}
            </Group>
            <Group title="Context">
              {area('shortBio')}
              {area('notes', 4)}
              <div>
                <Pick label="Mutual connections" value="" blank="Add a mutual connection" options={otherPeople.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => { if (v) setMutual((x) => [...x, Number(v)]); }} />
                {mutual.length > 0 && <ul className="mt-2 flex flex-wrap gap-1" aria-label="Mutual connections">{mutual.map((id) => <li key={id} className="chip">{personName(id)}<button type="button" className="ml-1 underline" aria-label={`Remove ${personName(id)}`} onClick={() => setMutual((x) => x.filter((y) => y !== id))}>Remove</button></li>)}</ul>}
              </div>
              {area('mutualConnectionsNote')}
              <div className="grid grid-cols-2 gap-3">{line('birthday')}{line('location')}{line('country')}
                <Pick label="Time zone" value={zone} blank="Not set" options={TIME_ZONES} onChange={setZone} />
                <Pick label="Preferred language" value={language} blank="Not set" options={LANGUAGES} onChange={setLanguage} /></div>
              {area('source', 2)}
              <div className="flex items-end gap-2">
                <div className="flex-1"><TextField label="Last verified" type="date" value={verified} max={today} onChange={setVerified} hint="When the title, company and email were last confirmed." /></div>
                <button type="button" className="btn mb-5" onClick={() => setVerified(today)}>Verified today</button>
              </div>
              {line('assistant')}
              <fieldset className="space-y-1"><legend className="text-sm font-medium">Specialty</legend>
                <ul className="grid grid-cols-2 gap-1">{SPECIALTIES.map((s) => <li key={s}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={specialty.includes(s)} onChange={(e) => setSpecialty((x) => (e.target.checked ? [...x, s] : x.filter((y) => y !== s)))} />{s}</label></li>)}</ul>
              </fieldset>
              <Pick label="Newsletter status" value={status} options={statusOptions} onChange={(v) => setStatus(v as NewsletterStatus)} />
              {wasUnsubscribed && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={again} onChange={(e) => { setAgain(e.target.checked); if (!e.target.checked && status === 'subscribed') setStatus('unsubscribed'); }} />This person has asked to be added to the newsletter again</label>}
              <p className="text-xs text-ink-muted">The app only records this choice. It never sends a newsletter. An unsubscribed person must not be added to any mailing.</p>
              {area('mailingAddress', 2)}
              {line('personalContext')}
            </Group>
            <Group title="Tags">
              <ul className="grid grid-cols-2 gap-1" aria-label="Known tags">{TAGS.map((t) => <li key={t}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tags.includes(t)} onChange={(e) => setTags((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))} />{t}</label></li>)}</ul>
              {tags.filter((t) => !(TAGS as readonly string[]).includes(t)).length > 0 && <ul className="flex flex-wrap gap-1" aria-label="Other tags">{tags.filter((t) => !(TAGS as readonly string[]).includes(t)).map((t) => <li key={t} className="chip">{t}<button type="button" className="ml-1 underline" aria-label={`Remove tag ${t}`} onClick={() => setTags((x) => x.filter((y) => y !== t))}>Remove</button></li>)}</ul>}
              <div className="flex items-end gap-2">
                <div className="flex-1"><TextField label="Add a tag" value={newTag} maxLength={TAG_MAX} autoComplete="off" onChange={setNewTag} hint="Any short label. No semicolons." /></div>
                <button type="button" className="btn mb-5" onClick={() => { const t = newTag.trim(); if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) setTags((x) => [...x, t]); setNewTag(''); }}>Add tag</button>
              </div>
              <p className="text-xs text-ink-muted">People tagged BlueHealer team are left out of Today, Needs attention and mailings.</p>
            </Group>
            <Group title="Current location">
              <p className="text-xs text-ink-muted">Where the person is now. This is personal data: it is left out of the weekly export unless you include personal fields.</p>
              <div className="grid grid-cols-2 gap-3">{line('currentCity')}{line('currentState')}{line('currentCountry')}</div>
            </Group>
            <Group title="Relationship">
              <div className="grid grid-cols-2 gap-3">
                <Pick label="Owner" value={owner} options={OWNERS} onChange={(v) => setOwner(v as Owner)} />
                <Pick label="Stage" value={stage} options={STAGES} onChange={(v) => setStage(v as Stage)} />
                <Pick label="Importance (1 to 5)" value={importance} options={['1', '2', '3', '4', '5']} onChange={setImportance} />
                <Pick label="Comfort (1 to 5)" value={comfort} blank="Not set" options={['1', '2', '3', '4', '5']} onChange={setComfort} />
                <Pick label="Sensitivity" value={sensitivity} options={['Normal', 'Restricted']} onChange={(v) => setSensitivity(v as Sensitivity)} />
                <TextField label="Agreed check-in date" type="date" value={agreed} onChange={setAgreed} hint="Keeps the person off the list until this date." />
                <TextField label="Imported last contact" type="date" value={lastContact} max={today} onChange={setLastContact} hint="A typed date from the hub. It does not change the ranking." />
                <Pick label="Imported last contact type" value={lastType} blank="Not set" options={LAST_CONTACT_TYPES} onChange={setLastType} />
                {line('nextAction')}
                <TextField label="Next action date" type="date" value={nextDate} onChange={setNextDate} />
              </div>
            </Group>
          </div>
        </details>
        <p className="text-xs text-ink-muted">Keep notes factual and professional, as if the person could read them. No amounts, shares or terms are kept in the CRM.</p>
        <ErrorLine error={error} onReload={conflict ? () => { void reload().then(onClose); } : undefined} />
        <div className="flex gap-2"><button className="btn btn-primary" type="submit" disabled={busy}>{edit ? 'Save' : 'Add person'}</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Sheet>
  );
}

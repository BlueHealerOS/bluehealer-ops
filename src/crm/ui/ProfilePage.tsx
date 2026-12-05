import { nextCheckIn, reason } from '../model/ranking.ts';
import { waitingOn } from '../model/ranking.ts';
import { lastInteractions } from '../model/derived.ts';
import { personExport, personExportFileName } from '../export.ts';
import { downloadText } from './download';
import { useCrm } from './crmCtx';
import { greeting } from '../model/names.ts';
import { noteLines } from '../model/merge.ts';
import { isTeam } from '../model/team.ts';
import { fmtDate } from './parts';
import { interactionsOf, orgNameOf, safeHttpUrl } from './viewModel';

function Group({ id, title, empty, children }: { id: string; title: string; empty: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="card">
      <h2 id={id} className="mb-1 text-base font-semibold">{title}</h2>
      <dl className="divide-y divide-hairline">{children}</dl>
      {empty && <p className="text-sm text-ink-muted">Nothing recorded yet. Choose Edit to add it.</p>}
    </section>
  );
}

export function ProfilePage({ id }: { id: number }) {
  const { data, cfg, today, openSheet, actions, notify } = useCrm();
  const p = data.people.find((x) => x.id === id);
  if (!p) return <p className="card text-sm">This person was not found. They may have been deleted. <a className="underline" href="#/crm/people">Back to people</a></p>;
  const ints = interactionsOf(p.id, data.interactions);
  const next = nextCheckIn(p, today, cfg);
  const wait = waitingOn(p, today, cfg);
  const last = lastInteractions(data.interactions).get(p.id);
  const nameOf = (pid: number) => data.people.find((x) => x.id === pid)?.name ?? 'Unknown';
  const row = (k: string, v: string | number | undefined) => <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">{k}</dt><dd className="text-right font-medium">{v ?? 'None'}</dd></div>;
  const item = (k: string, v: string | undefined) => (v ? <div className="flex justify-between gap-3 py-1 text-sm"><dt className="shrink-0 text-ink-muted">{k}</dt><dd className="whitespace-pre-line text-right font-medium">{v}</dd></div> : null);
  const lineItem = (k: string, v: string | undefined) => (v ? <div className="flex justify-between gap-3 py-1 text-sm"><dt className="shrink-0 text-ink-muted">{k}</dt><dd className="text-right font-medium">{noteLines(v).map((l) => <div key={l}>{l}</div>)}</dd></div> : null);
  const linkOrText = (v: string) => { const href = safeHttpUrl(v); return href ? <a className="underline" href={href} target="_blank" rel="noreferrer noopener">{v}</a> : v; };
  const dormant = p.stage === 'Dormant';
  return (
    <section aria-labelledby="person-h" className="space-y-5">
      <p className="text-sm"><a className="underline" href="#/crm/people">People</a></p>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="person-h" className="text-[1.75rem] md:text-display">{p.name}</h1>
          <p className="text-sm text-ink-muted"><a className="underline" href={`#/crm/org/${p.organizationId}`}>{orgNameOf(data.orgs, p.organizationId)}</a>, {p.relationshipType}</p>
          {isTeam(p) && <p className="mt-1"><span className="chip">BlueHealer team: left out of Today and reminders</span></p>}
          {!!p.tags?.length && <ul className="mt-1 flex flex-wrap gap-1" aria-label="Tags">{p.tags.map((t) => <li key={t} className="chip">{t}</li>)}</ul>}
          {p.sensitivity === 'Restricted' && <p className="mt-1"><span className="chip chip-danger">Restricted: left out of Today and indicators</span></p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => openSheet({ kind: 'log', personId: p.id })}>Log contact</button>
          <button className="btn" onClick={() => openSheet({ kind: 'snooze', person: p })}>Snooze</button>
          {dormant ? <button className="btn" onClick={() => void actions.setStage(p, 'Active').then(() => notify(`${p.name} is active again.`)).catch((e: Error) => notify(e.message))}>Make active</button>
            : <button className="btn" onClick={() => void actions.mute(p).catch((e: Error) => notify(e.message))}>Mute</button>}
          <button className="btn" onClick={() => openSheet({ kind: 'person', person: p })}>Edit</button>
          <button className="btn" onClick={() => { downloadText(personExportFileName(p), JSON.stringify(personExport(p, data, new Date()), null, 2), 'application/json'); notify(`Exported ${p.name}.`); }}>Export</button>
          <button className="btn" onClick={() => openSheet({ kind: 'delete', personId: p.id })}>Delete</button>
        </div>
      </div>
      <section aria-labelledby="next-h" className="card space-y-1">
        <h2 id="next-h" className="text-base font-semibold">Next check-in</h2>
        <p className="text-sm">{next ? `${next}${next <= today ? ' (due)' : ''}` : 'No date yet: this person has not been contacted and is not in an active stage.'}</p>
        {next && <p className="text-sm text-ink-muted">{reason(p, today, cfg, last)}</p>}
        {wait && <p className="text-sm">{wait === 'them' ? 'I am waiting on them.' : 'They are waiting on me.'} Accurate only for logged interactions.</p>}
      </section>
      <Group id="identity-h" title="Identity" empty={![p.honorific, p.firstName, p.middleName, p.lastName, p.suffix, p.goesBy, p.degrees, p.almaMater].some(Boolean)}>
        {item('Honorific', p.honorific)}{item('First name', p.firstName)}{item('Middle name', p.middleName)}{item('Last name', p.lastName)}{item('Suffix', p.suffix)}
        {item('Goes by', p.goesBy)}{item('Greeting', p.firstName || p.lastName ? `${greeting(p, 'first')} (informal), ${greeting(p, 'formal')} (formal)` : undefined)}{item('Degrees', p.degrees)}{item('Alma mater', p.almaMater)}
      </Group>
      <Group id="work-h" title="Work" empty={false}>
        <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">Organization</dt><dd className="text-right font-medium"><a className="underline" href={`#/crm/org/${p.organizationId}`}>{orgNameOf(data.orgs, p.organizationId)}</a></dd></div>
        {item('Job title', p.jobTitle)}{lineItem('Also affiliated', p.alsoAffiliated)}{item('Hub note path', p.hubPath)}
      </Group>
      <Group id="contact-h" title="Contact" empty={![p.email, p.emailStatus, p.otherEmails, p.workPhone, p.personalPhone, p.whatsApp, p.preferredChannel, p.linkedIn, p.profileLinks].some(Boolean)}>
        {item('Email', p.email)}{item('Email status', p.emailStatus)}{lineItem('Other emails', p.otherEmails)}{item('Work phone', p.workPhone)}{item('Personal phone', p.personalPhone)}{item('WhatsApp', p.whatsApp)}
        {item('Preferred channel', p.preferredChannel)}
        {p.linkedIn && <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">LinkedIn</dt><dd className="text-right font-medium">{linkOrText(p.linkedIn)}</dd></div>}
        {p.profileLinks && <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">Profile links</dt><dd className="space-y-0.5 text-right font-medium">{noteLines(p.profileLinks).map((l) => <div key={l}>{linkOrText(l)}</div>)}</dd></div>}
      </Group>
      <Group id="context-h" title="Context" empty={![p.shortBio, p.notes, p.mutualConnectionIds?.length, p.mutualConnectionsNote, p.birthday, p.source, p.location, p.country, p.currentCity, p.currentState, p.currentCountry, p.timeZone, p.preferredLanguage, p.lastVerified, p.assistant, p.specialty?.length, p.mailingAddress, p.personalContext].some(Boolean)}>
        {item('Short bio', p.shortBio)}{item('Notes', p.notes)}
        {!!p.mutualConnectionIds?.length && <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">Mutual connections</dt><dd className="text-right font-medium">{p.mutualConnectionIds.map((id, i) => <span key={id}>{i > 0 && ', '}{data.people.some((x) => x.id === id) ? <a className="underline" href={`#/crm/person/${id}`}>{nameOf(id)}</a> : 'Unknown'}</span>)}</dd></div>}
        {lineItem('Mutual connections note', p.mutualConnectionsNote)}{item('Birthday', p.birthday)}{item('Source', p.source)}{item('Location', p.location)}{item('Country', p.country)}
        {item('Current city', p.currentCity)}{item('Current state', p.currentState)}{item('Current country', p.currentCountry)}{item('Time zone', p.timeZone)}
        {item('Preferred language', p.preferredLanguage)}{item('Last verified', p.lastVerified)}{item('Assistant', p.assistant)}{item('Specialty', p.specialty?.join(', '))}
        <div className="flex justify-between gap-3 py-1 text-sm"><dt className="text-ink-muted">Newsletter status</dt><dd className="text-right font-medium">{p.newsletterStatus ?? 'not subscribed'}{p.newsletterStatus === 'unsubscribed' ? ' (do not add to any mailing)' : ''}</dd></div>
        {item('Mailing address', p.mailingAddress)}{item('Personal context', p.personalContext)}
      </Group>
      <section aria-labelledby="details-h" className="card">
        <h2 id="details-h" className="mb-1 text-base font-semibold">Relationship</h2>
        <dl className="divide-y divide-hairline">
          {row('Relationship type', p.relationshipType)}{row('Owner', p.owner)}{row('Stage', p.stage)}{row('Importance', p.importance ?? cfg.defaultImportance)}{row('Comfort', p.comfort)}
          {row('Agreed check-in', p.agreedCheckIn)}{row('Imported last contact', p.lastContactDate ? `${fmtDate(p.lastContactDate)}${p.lastContactType ? `, ${p.lastContactType}` : ''}` : p.lastContactType)}{row('Next action', p.nextAction ? `${p.nextAction}${p.nextActionDate ? ` (${fmtDate(p.nextActionDate)})` : ''}` : p.nextActionDate ? fmtDate(p.nextActionDate) : undefined)}{row('Last two-way contact', fmtDate(p.lastTwoWayAt))}{row('Last touch', fmtDate(p.lastTouchAt))}{row('Sensitivity', p.sensitivity)}
        </dl>
      </section>
      <section aria-labelledby="hist-h" className="space-y-2">
        <h2 id="hist-h" className="text-base font-semibold">Interaction history ({ints.length})</h2>
        {ints.length ? (
          <ul className="space-y-2" aria-label="Interaction history">
            {ints.map((i) => {
              const href = safeHttpUrl(i.sourceLink);
              return (
                <li key={i.id} className="card text-sm">
                  <p><strong>{i.date}</strong>, {i.type}, {i.direction}{i.peopleIds.length > 1 ? `, with ${i.peopleIds.filter((x) => x !== p.id).map(nameOf).join(', ')}` : ''}</p>
                  <p>{i.summary}</p>
                  {i.sourceLink && <p className="text-xs">{href ? <a className="underline" href={href} target="_blank" rel="noreferrer noopener">Source</a> : i.sourceLink}</p>}
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-ink-muted">No interactions yet. Use Log contact to add the first.</p>}
      </section>
    </section>
  );
}

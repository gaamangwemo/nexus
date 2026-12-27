import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '../utils/apiError';
import { Gift, Store, Tag, CalendarDays, Ticket, CheckCircle, XCircle } from 'lucide-react';
import { useActionModal } from '../hooks/useActionModal';
import { ImagePicker } from '../components/ImagePicker';
import { EditOfferModal, type OfferChanges } from '../components/EditOfferModal';
import { perkImageUrl, compressLogo, compressBanner } from '../utils/perkImages';

interface Partner {
  id: number;
  name: string;
  partner_type: 'coffee' | 'bookstore';
  campus: string | null;
  location: string | null;
  is_active: boolean;
  redeemed_count: number;
  partner_logo_version: string | null;
}

interface Offer {
  id: number;
  perk_type: 'partner_voucher';
  partner_name: string | null;
  title: string;
  description: string | null;
  credit_cost: string;
  discount_percent: number | null;
  stock: number | null;
  valid_days: number;
  is_active: boolean;
  claimed_count: number;
  used_count: number;
}

interface AdminEvent {
  id: number;
  title: string;
  event_type: string;
  starts_at: string;
  location: string;
  capacity: number;
  credit_cost: string;
  is_active: boolean;
  seats_taken: number;
  attended_count: number;
  banner_version: string | null;
}

interface Registration {
  id: number;
  ticket_code: string;
  status: string;
  first_name: string;
  last_name: string;
  student_id: string;
  checked_in_at: string | null;
}

interface Stats {
  credits_spent: string;
  discount_subsidy: string;
  unique_users: number;
}

const adminHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('adminToken')}` } });

const inputClass = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-600';
const btnPrimary = 'px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50';
const btnGhost = 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 hover:bg-gray-50';

const Section: React.FC<{ icon: React.ElementType; title: string; children: React.ReactNode }> = ({ icon: Icon, title, children }) => (
  <section className="bg-white rounded-2xl border border-gray-200 p-6">
    <h2 className="text-lg font-semibold mb-4 flex items-center gap-2" style={{ color: 'var(--gray-900)' }}>
      <Icon className="w-5 h-5" style={{ color: 'var(--green-800)' }} /> {title}
    </h2>
    {children}
  </section>
);

export const AdminPerks: React.FC = () => {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [modal, ask] = useActionModal();

  const [partnerForm, setPartnerForm] = useState({ name: '', partnerType: 'coffee', campus: '', location: '', pin: '' });
  const [offerForm, setOfferForm] = useState({
    perkType: 'partner_voucher', partnerId: '', title: '', description: '', creditCost: '', stock: '', validDays: '30',
  });
  const [eventForm, setEventForm] = useState({
    title: '', description: '', eventType: 'workshop', startsAt: '', location: '', capacity: '', creditCost: '',
  });
  const [checkInCode, setCheckInCode] = useState('');
  const [openEventId, setOpenEventId] = useState<number | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  // Images chosen in the create forms, uploaded right after the record is created
  const [newPartnerLogo, setNewPartnerLogo] = useState<string | null>(null);
  const [newEventBanner, setNewEventBanner] = useState<string | null>(null);
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/perks/admin/overview', adminHeaders());
      setPartners(res.data.partners);
      setOffers(res.data.offers);
      setEvents(res.data.events);
      setStats(res.data.stats);
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Failed to load rewards data'));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      showToast('success', success);
      await load();
      return true;
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Action failed'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const compressOrToast = async (file: File, kind: 'logo' | 'banner') => {
    try {
      return await (kind === 'logo' ? compressLogo(file) : compressBanner(file));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not process that image');
      return null;
    }
  };

  const uploadImage = (kind: 'partners' | 'events', id: number, image: string | null) =>
    axios.put(`/perks/admin/${kind}/${id}/${kind === 'partners' ? 'logo' : 'banner'}`, { image }, adminHeaders());

  const changeImage = async (kind: 'partners' | 'events', id: number, file: File) => {
    const image = await compressOrToast(file, kind === 'partners' ? 'logo' : 'banner');
    if (!image) return;
    await run(() => uploadImage(kind, id, image), kind === 'partners' ? 'Logo updated' : 'Banner updated');
  };

  const removeImage = (kind: 'partners' | 'events', id: number) =>
    run(() => uploadImage(kind, id, null), kind === 'partners' ? 'Logo removed' : 'Banner removed');

  const createPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(async () => {
      const res = await axios.post('/perks/admin/partners', partnerForm, adminHeaders());
      if (newPartnerLogo) await uploadImage('partners', res.data.partner.id, newPartnerLogo);
    }, 'Partner added');
    if (ok) {
      setPartnerForm({ name: '', partnerType: 'coffee', campus: '', location: '', pin: '' });
      setNewPartnerLogo(null);
    }
  };

  const resetPin = async (p: Partner) => {
    const pin = await ask({
      title: 'Reset shop PIN',
      message: <>Staff at <strong>{p.name}</strong> will need the new PIN to redeem vouchers. The old PIN stops working immediately.</>,
      confirmLabel: 'Update PIN',
      input: {
        label: 'New PIN',
        placeholder: '4–8 digits',
        type: 'password',
        inputMode: 'numeric',
        digitsOnly: true,
        maxLength: 8,
        validate: (v) => (/^\d{4,8}$/.test(v) ? null : 'PIN must be 4–8 digits'),
      },
    });
    if (pin === null) return;
    await run(() => axios.patch(`/perks/admin/partners/${p.id}`, { pin }, adminHeaders()), 'PIN updated');
  };

  const createOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(() => axios.post('/perks/admin/offers', offerForm, adminHeaders()), 'Offer created');
    if (ok) setOfferForm({ ...offerForm, title: '', description: '', creditCost: '', stock: '' });
  };

  const saveOffer = async (changes: OfferChanges) => {
    if (!editingOffer) return;
    const ok = await run(
      () => axios.patch(`/perks/admin/offers/${editingOffer.id}`, changes, adminHeaders()),
      'Offer updated'
    );
    if (ok) setEditingOffer(null);
  };

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...eventForm, startsAt: eventForm.startsAt ? new Date(eventForm.startsAt).toISOString() : '' };
    const ok = await run(async () => {
      const res = await axios.post('/perks/admin/events', payload, adminHeaders());
      if (newEventBanner) await uploadImage('events', res.data.event.id, newEventBanner);
    }, 'Event created');
    if (ok) {
      setEventForm({ title: '', description: '', eventType: 'workshop', startsAt: '', location: '', capacity: '', creditCost: '' });
      setNewEventBanner(null);
    }
  };

  const cancelEvent = async (ev: AdminEvent) => {
    const ok = await ask({
      title: 'Cancel event?',
      message: (
        <>
          <strong>{ev.title}</strong> will be cancelled.{' '}
          {ev.seats_taken > 0
            ? `All ${ev.seats_taken} ticket holder${ev.seats_taken === 1 ? '' : 's'} will be refunded and notified.`
            : 'No tickets have been sold yet.'}{' '}
          This can't be undone.
        </>
      ),
      confirmLabel: 'Cancel event',
      cancelLabel: 'Keep event',
      danger: true,
    });
    if (ok === null) return;
    await run(() => axios.patch(`/perks/admin/events/${ev.id}`, { isActive: false }, adminHeaders()), 'Event cancelled and tickets refunded');
  };

  const toggleRegistrations = async (eventId: number) => {
    if (openEventId === eventId) {
      setOpenEventId(null);
      return;
    }
    try {
      const res = await axios.get(`/perks/admin/events/${eventId}/registrations`, adminHeaders());
      setRegistrations(res.data.registrations);
      setOpenEventId(eventId);
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Failed to load registrations'));
    }
  };

  const checkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await axios.post('/perks/admin/events/check-in', { ticketCode: checkInCode }, adminHeaders());
      const c = res.data.checkedIn;
      showToast('success', `Checked in ${c.first_name} ${c.last_name} for ${c.title}`);
      setCheckInCode('');
      await load();
      if (openEventId) {
        const regs = await axios.get(`/perks/admin/events/${openEventId}/registrations`, adminHeaders());
        setRegistrations(regs.data.registrations);
      }
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Check-in failed'));
    } finally {
      setBusy(false);
    }
  };

  const activePartners = partners.filter((p) => p.is_active);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {modal}
      {editingOffer && (
        <EditOfferModal offer={editingOffer} busy={busy} onClose={() => setEditingOffer(null)} onSave={saveOffer} />
      )}
      {toast && (
        <div className={`fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-4 rounded-xl shadow-lg border max-w-sm bg-white ${
          toast.type === 'success' ? 'border-green-200 text-green-800' : 'border-red-200 text-red-800'}`}>
          {toast.type === 'success' ? <CheckCircle className="w-5 h-5 text-green-600" /> : <XCircle className="w-5 h-5 text-red-600" />}
          <span className="text-sm font-medium">{toast.text}</span>
        </div>
      )}

      <div className="flex items-center gap-3">
        <Gift className="w-7 h-7" style={{ color: 'var(--green-800)' }} />
        <h1 className="text-3xl font-semibold tracking-tight" style={{ color: 'var(--gray-900)' }}>Teacher Rewards</h1>
      </div>

      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            ['Credits spent on rewards', parseFloat(stats.credits_spent).toFixed(2)],
            ['Discount credits funded by NEXUS', parseFloat(stats.discount_subsidy).toFixed(2)],
            ['Teachers who claimed rewards', String(stats.unique_users)],
          ].map(([label, value]) => (
            <div key={label} className="bg-white rounded-2xl border border-gray-200 p-5">
              <p className="text-sm" style={{ color: 'var(--gray-500)' }}>{label}</p>
              <p className="text-3xl font-bold mt-1" style={{ color: 'var(--gray-900)' }}>{value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Partners */}
      <Section icon={Store} title="Campus partners">
        <form onSubmit={createPartner} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-5">
          <input className={`${inputClass} md:col-span-2`} placeholder="Shop name" value={partnerForm.name}
            onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })} required />
          <select className={inputClass} value={partnerForm.partnerType}
            onChange={(e) => setPartnerForm({ ...partnerForm, partnerType: e.target.value })}>
            <option value="coffee">Coffee</option>
            <option value="bookstore">Bookstore</option>
          </select>
          <input className={inputClass} placeholder="Campus" value={partnerForm.campus}
            onChange={(e) => setPartnerForm({ ...partnerForm, campus: e.target.value })} />
          <input className={inputClass} placeholder="Location" value={partnerForm.location}
            onChange={(e) => setPartnerForm({ ...partnerForm, location: e.target.value })} />
          <input className={inputClass} placeholder="Shop PIN (4–8 digits)" value={partnerForm.pin} inputMode="numeric"
            onChange={(e) => setPartnerForm({ ...partnerForm, pin: e.target.value.replace(/\D/g, '') })} required />
          <div className="md:col-span-6 flex items-center gap-6">
            <ImagePicker shape="logo" label="Shop logo (optional)" src={newPartnerLogo} disabled={busy}
              onPick={async (file) => setNewPartnerLogo(await compressOrToast(file, 'logo'))}
              onRemove={() => setNewPartnerLogo(null)} />
            <button className={btnPrimary} style={{ background: 'var(--green-800)' }} disabled={busy}>
              Add partner
            </button>
          </div>
        </form>
        <p className="text-xs mb-3" style={{ color: 'var(--gray-500)' }}>
          Give each shop its PIN and the redemption link: <span className="font-mono">{window.location.origin}/redeem</span>
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left" style={{ color: 'var(--gray-500)' }}>
              <th className="py-2">Logo</th><th>Name</th><th>Type</th><th>Location</th><th>Redeemed</th><th>Status</th><th></th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {partners.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3">
                    <ImagePicker shape="logo" disabled={busy}
                      src={perkImageUrl('partners', p.id, p.partner_logo_version)}
                      onPick={(file) => changeImage('partners', p.id, file)}
                      onRemove={() => removeImage('partners', p.id)} />
                  </td>
                  <td className="font-medium">{p.name}</td>
                  <td className="capitalize">{p.partner_type}</td>
                  <td>{[p.location, p.campus].filter(Boolean).join(' · ')}</td>
                  <td>{p.redeemed_count}</td>
                  <td>{p.is_active ? 'Active' : 'Paused'}</td>
                  <td className="text-right space-x-2 whitespace-nowrap">
                    <button className={btnGhost} onClick={() => resetPin(p)}>Reset PIN</button>
                    <button className={btnGhost} disabled={busy}
                      onClick={() => run(() => axios.patch(`/perks/admin/partners/${p.id}`, { isActive: !p.is_active }, adminHeaders()),
                        p.is_active ? 'Partner paused' : 'Partner activated')}>
                      {p.is_active ? 'Pause' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
              {partners.length === 0 && <tr><td colSpan={7} className="py-3" style={{ color: 'var(--gray-500)' }}>No partners yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Offers */}
      <Section icon={Tag} title="Perk Shop offers">
        <form onSubmit={createOffer} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-5">
          <select className={inputClass} value={offerForm.perkType}
            onChange={(e) => setOfferForm({ ...offerForm, perkType: e.target.value })}>
            <option value="partner_voucher">Partner voucher</option>
          </select>
          <select className={inputClass} value={offerForm.partnerId} required
            onChange={(e) => setOfferForm({ ...offerForm, partnerId: e.target.value })}>
            <option value="">Choose partner…</option>
            {activePartners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input className={`${inputClass} md:col-span-2`} placeholder="Title (e.g. Free regular coffee)" value={offerForm.title}
            onChange={(e) => setOfferForm({ ...offerForm, title: e.target.value })} required />
          <input className={inputClass} placeholder="Credit cost" type="number" step="0.5" min="0.5" value={offerForm.creditCost}
            onChange={(e) => setOfferForm({ ...offerForm, creditCost: e.target.value })} required />
          <input className={inputClass} placeholder="Stock (blank = unlimited)" type="number" min="0" value={offerForm.stock}
            onChange={(e) => setOfferForm({ ...offerForm, stock: e.target.value })} />
          <input className={`${inputClass} md:col-span-4`} placeholder="Description" value={offerForm.description}
            onChange={(e) => setOfferForm({ ...offerForm, description: e.target.value })} />
          <input className={inputClass} placeholder="Valid days" type="number" min="1" value={offerForm.validDays}
            onChange={(e) => setOfferForm({ ...offerForm, validDays: e.target.value })} required />
          <button className={btnPrimary} style={{ background: 'var(--green-800)' }} disabled={busy}>Create offer</button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left" style={{ color: 'var(--gray-500)' }}>
              <th className="py-2">Offer</th><th>Cost</th><th>Stock</th><th>Claimed / used</th><th>Status</th><th></th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {offers.map((o) => (
                <tr key={o.id}>
                  <td className="py-2">
                    <p className="font-medium">{o.title}</p>
                    <p className="text-xs" style={{ color: 'var(--gray-500)' }}>
                      {o.partner_name} · {o.valid_days} days
                    </p>
                  </td>
                  <td>{parseFloat(o.credit_cost)}</td>
                  <td>{o.stock === null ? '∞' : o.stock}</td>
                  <td>{o.claimed_count} / {o.used_count}</td>
                  <td>{o.is_active ? 'Active' : 'Hidden'}</td>
                  <td className="text-right space-x-2 whitespace-nowrap">
                    <button className={btnGhost} onClick={() => setEditingOffer(o)}>Edit</button>
                    <button className={btnGhost} disabled={busy}
                      onClick={() => run(() => axios.patch(`/perks/admin/offers/${o.id}`, { isActive: !o.is_active }, adminHeaders()),
                        o.is_active ? 'Offer hidden' : 'Offer activated')}>
                      {o.is_active ? 'Hide' : 'Show'}
                    </button>
                  </td>
                </tr>
              ))}
              {offers.length === 0 && <tr><td colSpan={6} className="py-3" style={{ color: 'var(--gray-500)' }}>No offers yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Events */}
      <Section icon={CalendarDays} title="Events">
        <form onSubmit={createEvent} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-5">
          <input className={`${inputClass} md:col-span-2`} placeholder="Title" value={eventForm.title}
            onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} required />
          <select className={inputClass} value={eventForm.eventType}
            onChange={(e) => setEventForm({ ...eventForm, eventType: e.target.value })}>
            <option value="workshop">Workshop</option>
            <option value="meetup">Meetup</option>
            <option value="talk">Talk</option>
          </select>
          <input className={inputClass} type="datetime-local" value={eventForm.startsAt}
            onChange={(e) => setEventForm({ ...eventForm, startsAt: e.target.value })} required />
          <input className={inputClass} placeholder="Capacity" type="number" min="1" value={eventForm.capacity}
            onChange={(e) => setEventForm({ ...eventForm, capacity: e.target.value })} required />
          <input className={inputClass} placeholder="Credit cost" type="number" step="0.5" min="0.5" value={eventForm.creditCost}
            onChange={(e) => setEventForm({ ...eventForm, creditCost: e.target.value })} required />
          <input className={`${inputClass} md:col-span-2`} placeholder="Location" value={eventForm.location}
            onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} required />
          <input className={`${inputClass} md:col-span-3`} placeholder="Description" value={eventForm.description}
            onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} />
          <div className="md:col-span-6 flex items-center gap-6">
            <ImagePicker shape="banner" label="Event banner (optional, wide image)" src={newEventBanner} disabled={busy}
              onPick={async (file) => setNewEventBanner(await compressOrToast(file, 'banner'))}
              onRemove={() => setNewEventBanner(null)} />
            <button className={btnPrimary} style={{ background: 'var(--green-800)' }} disabled={busy}>Create event</button>
          </div>
        </form>

        <form onSubmit={checkIn} className="flex gap-3 mb-5 items-center">
          <Ticket className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--green-800)' }} />
          <input className={`${inputClass} max-w-xs font-mono`} placeholder="TKT-XXXX-XXXX" value={checkInCode}
            onChange={(e) => setCheckInCode(e.target.value.toUpperCase())} required />
          <button className={btnPrimary} style={{ background: 'var(--green-800)' }} disabled={busy}>Check in</button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left" style={{ color: 'var(--gray-500)' }}>
              <th className="py-2">Banner</th><th>Event</th><th>When</th><th>Seats</th><th>Attended</th><th>Status</th><th></th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {events.map((ev) => (
                <React.Fragment key={ev.id}>
                  <tr>
                    <td className="py-2 pr-3">
                      <ImagePicker shape="banner" disabled={busy}
                        src={perkImageUrl('events', ev.id, ev.banner_version)}
                        onPick={(file) => changeImage('events', ev.id, file)}
                        onRemove={() => removeImage('events', ev.id)} />
                    </td>
                    <td>
                      <p className="font-medium">{ev.title}</p>
                      <p className="text-xs capitalize" style={{ color: 'var(--gray-500)' }}>{ev.event_type} · {ev.location} · {parseFloat(ev.credit_cost)} credits</p>
                    </td>
                    <td>{new Date(ev.starts_at).toLocaleString()}</td>
                    <td>{ev.seats_taken} / {ev.capacity}</td>
                    <td>{ev.attended_count}</td>
                    <td>{!ev.is_active ? 'Cancelled' : new Date(ev.starts_at) < new Date() ? 'Past' : 'Upcoming'}</td>
                    <td className="text-right space-x-2 whitespace-nowrap">
                      <button className={btnGhost} onClick={() => toggleRegistrations(ev.id)}>
                        {openEventId === ev.id ? 'Hide list' : 'Attendees'}
                      </button>
                      {ev.is_active && new Date(ev.starts_at) > new Date() && (
                        <button className={btnGhost} style={{ color: 'var(--red)' }} disabled={busy} onClick={() => cancelEvent(ev)}>Cancel</button>
                      )}
                    </td>
                  </tr>
                  {openEventId === ev.id && (
                    <tr>
                      <td colSpan={7} className="pb-4">
                        <div className="rounded-xl p-4" style={{ background: 'var(--gray-100)' }}>
                          {registrations.length === 0 ? (
                            <p className="text-sm" style={{ color: 'var(--gray-500)' }}>No registrations yet.</p>
                          ) : (
                            <ul className="space-y-1 text-sm">
                              {registrations.map((r) => (
                                <li key={r.id} className="flex justify-between gap-3">
                                  <span>{r.first_name} {r.last_name} <span style={{ color: 'var(--gray-500)' }}>({r.student_id})</span></span>
                                  <span className="font-mono text-xs">{r.ticket_code}</span>
                                  <span className="capitalize w-24 text-right">{r.status}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
              {events.length === 0 && <tr><td colSpan={7} className="py-3" style={{ color: 'var(--gray-500)' }}>No events yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
};

export default AdminPerks;

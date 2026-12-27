import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '../utils/apiError';
import {
  Gift, Coffee, BookOpen, CalendarDays, MapPin, Ticket,
  CheckCircle, XCircle, Copy, Info, Presentation, Mic, Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useActionModal } from '../hooks/useActionModal';
import { perkImageUrl } from '../utils/perkImages';

interface PerkBalance {
  timeCredits: number;
  earnedTotal: number;
  perkSpent: number;
  spendable: number;
}

interface Offer {
  id: number;
  perk_type: 'partner_voucher';
  title: string;
  description: string | null;
  credit_cost: string;
  discount_percent: number | null;
  stock: number | null;
  valid_days: number;
  partner_name: string | null;
  partner_type: 'coffee' | 'bookstore' | null;
  campus: string | null;
  location: string | null;
  partner_id: number | null;
  partner_logo_version: string | null;
}

interface RewardEvent {
  id: number;
  title: string;
  description: string | null;
  event_type: 'workshop' | 'meetup' | 'talk';
  starts_at: string;
  location: string;
  capacity: number;
  credit_cost: string;
  seats_taken: number;
  is_registered: boolean;
  banner_version: string | null;
}

interface MyPerk {
  id: number;
  perk_type: 'partner_voucher';
  code: string;
  status: 'available' | 'reserved' | 'used' | 'redeemed' | 'expired';
  discount_percent: number | null;
  expires_at: string;
  redeemed_at: string | null;
  title: string;
  description: string | null;
  partner_name: string | null;
  partner_type: 'coffee' | 'bookstore' | null;
  location: string | null;
  partner_id: number | null;
  partner_logo_version: string | null;
}

interface MyTicket {
  id: number;
  ticket_code: string;
  status: 'registered' | 'attended' | 'cancelled';
  credits_paid: string;
  title: string;
  event_type: string;
  starts_at: string;
  location: string;
  event_id: number;
  banner_version: string | null;
}

type Tab = 'shop' | 'events' | 'mine';

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const offerIcon = (offer: { perk_type: string; partner_type: string | null }) => {
  return offer.partner_type === 'coffee' ? Coffee : BookOpen;
};

// Shared "ledger card" look used by every tile and badge on this page
const CARD_STYLE: React.CSSProperties = {
  background: 'var(--gray-100)',
  border: '1px solid var(--gray-300)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-sm)',
};

// Shows the partner's logo when one is uploaded, otherwise a generic icon
const IconTile: React.FC<{ icon: React.ElementType; imageUrl?: string | null; alt?: string }> = ({ icon: Icon, imageUrl, alt }) => (
  <div className="w-14 h-14 flex-shrink-0 flex items-center justify-center overflow-hidden" style={CARD_STYLE}>
    {imageUrl ? (
      <img src={imageUrl} alt={alt || ''} className="w-full h-full object-cover" loading="lazy" />
    ) : (
      <Icon className="w-6 h-6" style={{ color: 'var(--gray-900)' }} />
    )}
  </div>
);

// Fallback header icon per event type when no banner is uploaded
const EVENT_TYPE_ICONS: Record<string, React.ElementType> = {
  workshop: Presentation,
  meetup: Users,
  talk: Mic,
};

// Full-width event banner across the top of a card
const EventBanner: React.FC<{ eventId: number; version: string | null; title: string; className?: string }> = ({ eventId, version, title, className = 'h-44' }) => {
  const url = perkImageUrl('events', eventId, version);
  if (!url) return null;
  return <img src={url} alt={title} className={`w-full object-cover ${className}`} loading="lazy" />;
};

// Badges share one neutral style; the dot colour carries the meaning
const STATUS_STYLES: Record<string, { label: string; dot: string }> = {
  available: { label: 'Ready to use', dot: 'var(--green-500)' },
  reserved: { label: 'Applied to a pending request', dot: 'var(--warning)' },
  used: { label: 'Used', dot: 'var(--gray-300)' },
  redeemed: { label: 'Redeemed', dot: 'var(--gray-300)' },
  expired: { label: 'Expired', dot: 'var(--red)' },
  registered: { label: 'Confirmed', dot: 'var(--green-500)' },
  attended: { label: 'Attended', dot: 'var(--gray-300)' },
  cancelled: { label: 'Cancelled', dot: 'var(--gray-300)' },
};

const StatusPill: React.FC<{ status: string }> = ({ status }) => {
  const s = STATUS_STYLES[status] || STATUS_STYLES.used;
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider px-3 py-1 whitespace-nowrap"
      style={{ ...CARD_STYLE, color: 'var(--gray-500)', letterSpacing: '0.05em' }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.dot }} />
      {s.label}
    </span>
  );
};

const Rewards: React.FC = () => {
  const { updateUser } = useAuth();
  const [tab, setTab] = useState<Tab>('shop');
  const [modal, ask] = useActionModal();
  const [balance, setBalance] = useState<PerkBalance | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [events, setEvents] = useState<RewardEvent[]>([]);
  const [monthlyCap, setMonthlyCap] = useState(4);
  const [perks, setPerks] = useState<MyPerk[]>([]);
  const [tickets, setTickets] = useState<MyTicket[]>([]);
  const [cancelCutoff, setCancelCutoff] = useState(24);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<
    { kind: 'offer'; item: Offer } | { kind: 'event'; item: RewardEvent } | null
  >(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const applyBalance = useCallback((b: PerkBalance) => {
    setBalance(b);
    updateUser({ timeCredits: b.timeCredits });
  }, [updateUser]);

  const loadAll = useCallback(async () => {
    try {
      const [summary, shop, mine] = await Promise.all([
        axios.get('/perks/summary'),
        axios.get('/perks/shop'),
        axios.get('/perks/mine'),
      ]);
      setBalance(summary.data.balance);
      setOffers(shop.data.offers);
      setEvents(shop.data.events);
      setMonthlyCap(shop.data.monthlyVoucherCap);
      setPerks(mine.data.perks);
      setTickets(mine.data.tickets);
      setCancelCutoff(mine.data.cancelCutoffHours);
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Could not load rewards'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const buy = async () => {
    if (!confirming) return;
    const key = `${confirming.kind}-${confirming.item.id}`;
    setBusyKey(key);
    try {
      const url = confirming.kind === 'offer'
        ? `/perks/offers/${confirming.item.id}/buy`
        : `/perks/events/${confirming.item.id}/register`;
      const res = await axios.post(url);
      applyBalance(res.data.balance);
      showToast('success', confirming.kind === 'offer'
        ? 'Reward claimed! Find it under My Rewards.'
        : 'Ticket booked! Find it under My Rewards.');
      setConfirming(null);
      await loadAll();
      setTab('mine');
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Something went wrong'));
      setConfirming(null);
    } finally {
      setBusyKey(null);
    }
  };

  const cancelTicket = async (ticket: MyTicket) => {
    const ok = await ask({
      title: 'Cancel ticket?',
      message: <>Your seat at <strong>{ticket.title}</strong> will be released and <strong>{parseFloat(ticket.credits_paid)} credits</strong> refunded to your balance.</>,
      confirmLabel: 'Cancel ticket',
      cancelLabel: 'Keep ticket',
      danger: true,
    });
    if (ok === null) return;
    setBusyKey(`ticket-${ticket.id}`);
    try {
      const res = await axios.post(`/perks/events/registrations/${ticket.id}/cancel`);
      applyBalance(res.data.balance);
      showToast('success', 'Ticket cancelled and credits refunded.');
      await loadAll();
    } catch (err) {
      showToast('error', apiErrorMessage(err, 'Could not cancel ticket'));
    } finally {
      setBusyKey(null);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showToast('success', 'Code copied');
    } catch {
      showToast('error', 'Could not copy. Select the code manually.');
    }
  };

  const spendable = balance?.spendable ?? 0;
  const vouchers = offers.filter((o) => o.perk_type === 'partner_voucher');
  const activePerks = perks.filter((p) =>
    p.perk_type === 'partner_voucher' && (p.status === 'available' || p.status === 'reserved')
  );
  const pastPerks = perks.filter((p) =>
    p.perk_type === 'partner_voucher' && p.status !== 'available' && p.status !== 'reserved'
  );
  const upcomingTickets = tickets.filter((t) => t.status === 'registered' && new Date(t.starts_at) > new Date());
  const pastTickets = tickets.filter((t) => !upcomingTickets.includes(t));

  const OfferCard: React.FC<{ offer: Offer }> = ({ offer }) => {
    const Icon = offerIcon(offer);
    const cost = parseFloat(offer.credit_cost);
    const soldOut = offer.stock !== null && offer.stock <= 0;
    const affordable = spendable >= cost;
    const logoUrl = perkImageUrl('partners', offer.partner_id, offer.partner_logo_version);
    return (
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5">
        {/* Header: partner logo (fitted, never cropped) or a large icon */}
        <div
          className="relative h-48 flex items-center justify-center border-b border-gray-200"
          style={{ background: logoUrl ? 'var(--white)' : 'var(--gray-100)' }}
        >
          {logoUrl ? (
            <img src={logoUrl} alt={offer.partner_name || ''} className="w-full h-full object-contain p-5" loading="lazy" />
          ) : (
            <Icon className="w-14 h-14" style={{ color: 'var(--gray-900)' }} strokeWidth={1.5} />
          )}
          {offer.stock !== null && (
            <span
              className="absolute top-3 right-3 text-xs font-medium px-2.5 py-1"
              style={{ ...CARD_STYLE, background: 'var(--white)', color: soldOut ? 'var(--red)' : 'var(--gray-500)' }}
            >
              {soldOut ? 'Out of stock' : `${offer.stock} left`}
            </span>
          )}
        </div>
        <div className="p-6 flex flex-col flex-1">
        <h3 className="font-semibold text-lg mb-1" style={{ color: 'var(--gray-900)' }}>{offer.title}</h3>
        {offer.partner_name && (
          <p className="text-sm font-medium mb-1" style={{ color: 'var(--green-800)' }}>{offer.partner_name}</p>
        )}
        {offer.location && (
          <p className="text-xs flex items-center gap-1 mb-2" style={{ color: 'var(--gray-500)' }}>
            <MapPin className="w-3 h-3" /> {offer.location}{offer.campus ? ` · ${offer.campus}` : ''}
          </p>
        )}
        {offer.description && (
          <p className="text-sm mb-4 flex-1" style={{ color: 'var(--gray-500)' }}>{offer.description}</p>
        )}
        <p className="text-xs mb-4" style={{ color: 'var(--gray-500)' }}>Valid for {offer.valid_days} days after claiming</p>
        <div className="flex items-center justify-between mt-auto pt-4 border-t border-gray-100">
          <span className="font-bold text-lg" style={{ color: 'var(--gray-900)' }}>
            {cost} <span className="text-sm font-medium" style={{ color: 'var(--gray-500)' }}>credits</span>
          </span>
          <button
            onClick={() => setConfirming({ kind: 'offer', item: offer })}
            disabled={soldOut || !affordable || busyKey !== null}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: 'var(--green-800)' }}
            title={!affordable ? 'Not enough earned teaching credits' : undefined}
          >
            Claim
          </button>
        </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2" style={{ borderColor: 'var(--green-800)' }} />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-12 py-12">
      {modal}
      {toast && (
        <div
          className={`fixed top-6 right-6 z-50 flex items-center gap-3 px-5 py-4 rounded-xl shadow-lg border max-w-sm bg-white ${
            toast.type === 'success' ? 'border-green-200 text-green-800' : 'border-red-200 text-red-800'
          }`}
        >
          {toast.type === 'success'
            ? <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0" />
            : <XCircle className="w-5 h-5 text-red-600 flex-shrink-0" />}
          <span className="text-sm font-medium">{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3 mb-2">
        <Gift className="w-7 h-7" style={{ color: 'var(--green-800)' }} />
        <h1 className="text-4xl font-semibold tracking-tighter" style={{ color: 'var(--gray-900)' }}>Rewards</h1>
      </div>
      <p className="mb-8" style={{ color: 'var(--gray-500)' }}>
        Teach on NEXUS and spend what you earn on campus treats and exclusive events.
      </p>

      {/* Balance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="rounded-2xl p-6 text-white" style={{ background: 'var(--green-800)' }}>
          <p className="text-sm font-medium opacity-80">Available for rewards</p>
          <p className="text-4xl font-bold tracking-tight mt-1">{spendable.toFixed(2)}</p>
          <p className="text-xs opacity-70 mt-1">earned teaching credits</p>
        </div>
        <div className="rounded-2xl p-6 bg-white border border-gray-200">
          <p className="text-sm font-medium" style={{ color: 'var(--gray-500)' }}>Spent on rewards</p>
          <p className="text-3xl font-bold tracking-tight mt-1" style={{ color: 'var(--gray-900)' }}>
            {(balance?.perkSpent ?? 0).toFixed(2)}
          </p>
        </div>
      </div>
      <p className="text-xs flex items-start gap-1.5 mb-8" style={{ color: 'var(--gray-500)' }}>
        <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
        Only credits you earn by teaching can be spent here. Purchased and welcome credits can't be used for rewards.
      </p>

      {/* Tabs */}
      <div className="flex gap-2 mb-8 border-b border-gray-200">
        {([
          ['shop', 'Perk Shop'],
          ['events', 'Events'],
          ['mine', `My Rewards${activePerks.length + upcomingTickets.length ? ` (${activePerks.length + upcomingTickets.length})` : ''}`],
        ] as [Tab, string][]).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className="px-4 py-3 text-sm font-semibold -mb-px border-b-2 transition-colors"
            style={{
              borderColor: tab === key ? 'var(--green-800)' : 'transparent',
              color: tab === key ? 'var(--green-800)' : 'var(--gray-500)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'shop' && (
        <div className="space-y-10">
          <section>
            <h2 className="text-xl font-semibold mb-1" style={{ color: 'var(--gray-900)' }}>Campus coffee & bookstore vouchers</h2>
            <p className="text-sm mb-4" style={{ color: 'var(--gray-500)' }}>
              From partner shops around campus. Limit of {monthlyCap} vouchers per month.
            </p>
            {vouchers.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--gray-500)' }}>No partner vouchers available right now.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {vouchers.map((o) => <OfferCard key={o.id} offer={o} />)}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'events' && (
        <section>
          <p className="text-sm mb-6" style={{ color: 'var(--gray-500)' }}>
            Workshops, meetups and talks for NEXUS mentors. Cancel up to {cancelCutoff} hours before for a full refund.
          </p>
          {events.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--gray-500)' }}>No upcoming events. Check back soon!</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {events.map((ev) => {
                const cost = parseFloat(ev.credit_cost);
                const full = ev.seats_taken >= ev.capacity;
                const seatsLeft = Math.max(0, ev.capacity - ev.seats_taken);
                const bannerUrl = perkImageUrl('events', ev.id, ev.banner_version);
                const TypeIcon = EVENT_TYPE_ICONS[ev.event_type] || CalendarDays;
                return (
                  <div key={ev.id} className="bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5">
                    {/* Header: event banner (fitted, never cropped) or a large type icon */}
                    <div
                      className="relative h-48 flex items-center justify-center border-b border-gray-200"
                      style={{ background: bannerUrl ? 'var(--white)' : 'var(--gray-100)' }}
                    >
                      {bannerUrl ? (
                        <img src={bannerUrl} alt={ev.title} className="w-full h-full object-contain p-5" loading="lazy" />
                      ) : (
                        <TypeIcon className="w-14 h-14" style={{ color: 'var(--gray-900)' }} strokeWidth={1.5} />
                      )}
                      <span
                        className="absolute top-3 left-3 text-xs font-medium uppercase tracking-wider px-2.5 py-1"
                        style={{ ...CARD_STYLE, background: 'var(--white)', color: 'var(--gray-500)', letterSpacing: '0.05em' }}
                      >
                        {ev.event_type}
                      </span>
                      <span
                        className="absolute top-3 right-3 text-xs font-medium px-2.5 py-1"
                        style={{ ...CARD_STYLE, background: 'var(--white)', color: full ? 'var(--red)' : 'var(--gray-500)' }}
                      >
                        {full ? 'Fully booked' : `${seatsLeft} seat${seatsLeft === 1 ? '' : 's'} left`}
                      </span>
                    </div>
                    <div className="p-6 flex flex-col flex-1">
                    <h3 className="font-semibold text-lg mb-2" style={{ color: 'var(--gray-900)' }}>{ev.title}</h3>
                    {ev.description && <p className="text-sm mb-4" style={{ color: 'var(--gray-500)' }}>{ev.description}</p>}
                    <div className="space-y-1.5 text-sm mb-4" style={{ color: 'var(--gray-700)' }}>
                      <p className="flex items-center gap-2"><CalendarDays className="w-4 h-4" /> {formatDate(ev.starts_at)}</p>
                      <p className="flex items-center gap-2"><MapPin className="w-4 h-4" /> {ev.location}</p>
                    </div>
                    <div className="flex items-center justify-between mt-auto pt-4 border-t border-gray-100">
                      <span className="font-bold text-lg" style={{ color: 'var(--gray-900)' }}>
                        {cost} <span className="text-sm font-medium" style={{ color: 'var(--gray-500)' }}>credits</span>
                      </span>
                      {ev.is_registered ? (
                        <span className="text-sm font-semibold flex items-center gap-1" style={{ color: 'var(--green-800)' }}>
                          <CheckCircle className="w-4 h-4" /> You're going
                        </span>
                      ) : (
                        <button
                          onClick={() => setConfirming({ kind: 'event', item: ev })}
                          disabled={full || spendable < cost || busyKey !== null}
                          className="px-4 py-2 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                          style={{ background: 'var(--green-800)' }}
                        >
                          {full ? 'Fully booked' : 'Get ticket'}
                        </button>
                      )}
                    </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'mine' && (
        <div className="space-y-10">
          <section>
            <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--gray-900)' }}>Active</h2>
            {activePerks.length === 0 && upcomingTickets.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--gray-500)' }}>
                Nothing yet. Claim something from the Perk Shop or book an event.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {activePerks.map((p) => {
                  const Icon = offerIcon(p);
                  return (
                    <div key={`p-${p.id}`} className="bg-white rounded-2xl border border-gray-200 p-6">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex items-center gap-3">
                          <IconTile icon={Icon} imageUrl={perkImageUrl('partners', p.partner_id, p.partner_logo_version)} alt={p.partner_name || ''} />
                          <div>
                            <h3 className="font-semibold" style={{ color: 'var(--gray-900)' }}>{p.title}</h3>
                            {p.partner_name && <p className="text-sm" style={{ color: 'var(--gray-500)' }}>{p.partner_name}</p>}
                          </div>
                        </div>
                        <StatusPill status={p.status} />
                      </div>
                      {p.perk_type === 'partner_voucher' ? (
                        <>
                          <p className="text-xs mb-2" style={{ color: 'var(--gray-500)' }}>Show this code at the counter. Staff will enter it with their shop PIN.</p>
                          <div className="flex items-center gap-2 rounded-xl px-4 py-3 mb-3" style={{ background: 'var(--gray-100)' }}>
                            <span className="font-mono text-2xl font-bold tracking-widest flex-1 select-all" style={{ color: 'var(--gray-900)' }}>{p.code}</span>
                            <button onClick={() => copyCode(p.code)} className="p-2 rounded-lg hover:bg-white" aria-label="Copy code">
                              <Copy className="w-4 h-4" style={{ color: 'var(--gray-500)' }} />
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className="text-sm mb-3" style={{ color: 'var(--gray-700)' }}>
                          {p.status === 'reserved'
                            ? `${p.discount_percent}% off is held on a pending request. It's charged when the teacher accepts, or returned if they decline.`
                            : `${p.discount_percent}% off applies automatically to your next exchange request.`}
                        </p>
                      )}
                      <p className="text-xs" style={{ color: 'var(--gray-500)' }}>Expires {formatDay(p.expires_at)}</p>
                    </div>
                  );
                })}
                {upcomingTickets.map((t) => (
                  <div key={`t-${t.id}`} className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                    <EventBanner eventId={t.event_id} version={t.banner_version} title={t.title} className="h-28" />
                    <div className="p-6">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-3">
                        <IconTile icon={Ticket} />
                        <div>
                          <h3 className="font-semibold" style={{ color: 'var(--gray-900)' }}>{t.title}</h3>
                          <p className="text-sm capitalize" style={{ color: 'var(--gray-500)' }}>{t.event_type}</p>
                        </div>
                      </div>
                      <StatusPill status={t.status} />
                    </div>
                    <div className="space-y-1 text-sm mb-3" style={{ color: 'var(--gray-700)' }}>
                      <p className="flex items-center gap-2"><CalendarDays className="w-4 h-4" /> {formatDate(t.starts_at)}</p>
                      <p className="flex items-center gap-2"><MapPin className="w-4 h-4" /> {t.location}</p>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl px-4 py-3 mb-3" style={{ background: 'var(--gray-100)' }}>
                      <span className="font-mono text-2xl font-bold tracking-widest flex-1 select-all" style={{ color: 'var(--gray-900)' }}>{t.ticket_code}</span>
                      <button onClick={() => copyCode(t.ticket_code)} className="p-2 rounded-lg hover:bg-white" aria-label="Copy ticket code">
                        <Copy className="w-4 h-4" style={{ color: 'var(--gray-500)' }} />
                      </button>
                    </div>
                    <button
                      onClick={() => cancelTicket(t)}
                      disabled={busyKey !== null}
                      className="text-sm font-medium hover:underline disabled:opacity-50"
                      style={{ color: 'var(--red)' }}
                    >
                      Cancel ticket
                    </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {(pastPerks.length > 0 || pastTickets.length > 0) && (
            <section>
              <h2 className="text-xl font-semibold mb-4" style={{ color: 'var(--gray-900)' }}>History</h2>
              <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
                {pastPerks.map((p) => (
                  <div key={`hp-${p.id}`} className="flex items-center justify-between gap-3 px-6 py-4">
                    <div>
                      <p className="font-medium text-sm" style={{ color: 'var(--gray-900)' }}>{p.title}</p>
                      <p className="text-xs" style={{ color: 'var(--gray-500)' }}>
                        {p.partner_name ? `${p.partner_name} · ` : ''}
                        {p.redeemed_at ? `on ${formatDay(p.redeemed_at)}` : `expired ${formatDay(p.expires_at)}`}
                      </p>
                    </div>
                    <StatusPill status={p.status} />
                  </div>
                ))}
                {pastTickets.map((t) => (
                  <div key={`ht-${t.id}`} className="flex items-center justify-between gap-3 px-6 py-4">
                    <div>
                      <p className="font-medium text-sm" style={{ color: 'var(--gray-900)' }}>{t.title}</p>
                      <p className="text-xs" style={{ color: 'var(--gray-500)' }}>{formatDay(t.starts_at)}</p>
                    </div>
                    <StatusPill status={t.status === 'registered' ? 'expired' : t.status} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Confirm modal */}
      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4" onClick={() => setConfirming(null)}>
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-2" style={{ color: 'var(--gray-900)' }}>
              {confirming.kind === 'offer' ? 'Claim this reward?' : 'Book this event?'}
            </h3>
            <p className="text-sm mb-1" style={{ color: 'var(--gray-700)' }}>{confirming.item.title}</p>
            <p className="text-sm mb-5" style={{ color: 'var(--gray-500)' }}>
              {parseFloat(confirming.item.credit_cost)} credits will be deducted from your balance.
              {confirming.kind === 'offer' && ' Claimed rewards are non-refundable.'}
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirming(null)} className="flex-1 py-2.5 rounded-lg border border-gray-300 text-sm font-medium" style={{ color: 'var(--gray-700)' }}>
                Cancel
              </button>
              <button
                onClick={buy}
                disabled={busyKey !== null}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-50"
                style={{ background: 'var(--green-800)' }}
              >
                {busyKey ? 'Processing…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Rewards;

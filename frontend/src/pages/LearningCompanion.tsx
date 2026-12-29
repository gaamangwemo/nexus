import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RotateCcw, Sparkles, Star, Users } from 'lucide-react';

interface PeerMatch {
  id: string;
  title: string;
  description: string;
  category?: string | null;
  creditsRequired: number;
  durationPerWeek?: string | null;
  rating: number;
  ratingCount: number;
  ownerId: string;
  ownerName: string;
  ownerPicture?: string | null;
  /** 0-100 semantic similarity, or null when embeddings are unavailable. */
  similarity: number | null;
}

interface LearningJourney {
  skill: string;
  goal: string;
}

interface OwnMatch {
  title: string;
  similarity: number;
}

interface SemanticSearchResponse {
  query: string;
  semantic: boolean;
  results: PeerMatch[];
  /** Set when the learner's own offer matched but cannot be recommended to them. */
  ownMatch?: OwnMatch | null;
}


export const LearningCompanion: React.FC = () => {
  const [skill, setSkill] = useState('');
  const [goal, setGoal] = useState('');
  const [learningJourney, setLearningJourney] = useState<LearningJourney | null>(null);
  const [peerMatches, setPeerMatches] = useState<PeerMatch[]>([]);
  const [ownMatch, setOwnMatch] = useState<OwnMatch | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [semanticActive, setSemanticActive] = useState(false);

  // Ranking happens on the server: the skill and goal are embedded and compared
  // against every published offer by cosine similarity, so an offer worded
  // differently from the request can still match.
  const findPeerMatches = async (requestedSkill: string, requestedGoal: string) => {
    setPeerMatches([]);
    setOwnMatch(null);
    setLoadError('');
    setLoading(true);

    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const params = new URLSearchParams({ skill: requestedSkill, goal: requestedGoal });
      const response = await fetch(`${apiUrl}/skills/semantic-search?${params.toString()}`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Peer skill offers could not be loaded. Please try again.');

      const payload: SemanticSearchResponse = await response.json();
      if (!payload || !Array.isArray(payload.results)) {
        throw new Error('Peer skill offers returned an unexpected response.');
      }

      setSemanticActive(Boolean(payload.semantic));
      setPeerMatches(payload.results);
      setOwnMatch(payload.ownMatch ?? null);
    } catch (error) {

      console.error('Error finding peer skill offers:', error);
      setLoadError(error instanceof Error ? error.message : 'Peer skill offers could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const startJourney = async (event: FormEvent) => {
    event.preventDefault();
    const requestedSkill = skill.trim();
    const requestedGoal = goal.trim();
    if (!requestedSkill || !requestedGoal) return;

    setLearningJourney({ skill: requestedSkill, goal: requestedGoal });
    await findPeerMatches(requestedSkill, requestedGoal);
  };

  const resetJourney = () => {
    setLearningJourney(null);
    setPeerMatches([]);
    setLoadError('');
  };


  return (
    <div className="page-background min-h-screen">
      <div className="max-w-7xl mx-auto px-6 md:px-12 py-10 md:py-16">
        <div className="mb-10 flex flex-col md:flex-row md:items-end md:justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 mb-3" style={{ color: 'var(--green-700)' }}>
              <Sparkles className="w-5 h-5" />
              <span className="text-sm font-bold uppercase tracking-widest">{semanticActive ? 'AI Learning Companion' : 'Peer Matching'}</span>

            </div>
            <h1 className="text-4xl font-semibold tracking-tight" style={{ color: 'var(--gray-900)' }}>
              Turn curiosity into a clear next step.
            </h1>
          </div>
          {learningJourney && (
            <button onClick={resetJourney} className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--gray-700)' }}>
              <RotateCcw className="w-4 h-4" />
              Start another journey
            </button>
          )}
        </div>

        {!learningJourney ? (
          <div className="max-w-3xl mx-auto">
            <form onSubmit={startJourney} className="rounded-3xl p-7 md:p-10 border" style={{ borderColor: 'var(--gray-300)', background: 'white', boxShadow: 'var(--shadow-md)' }}>
              <div className="mb-8">
                <h2 className="text-2xl font-bold mb-2" style={{ color: 'var(--gray-900)' }}>What do you want to learn?</h2>
                <p style={{ color: 'var(--gray-500)' }}>Tell us your skill and goal to find relevant NEXUS peer offers.</p>
              </div>

              <label className="block mb-6">
                <span className="text-sm font-bold mb-2 block" style={{ color: 'var(--gray-700)' }}>Skill</span>
                <input
                  className="input-field"
                  placeholder="e.g. Public speaking"
                  value={skill}
                  onChange={(event) => setSkill(event.target.value)}
                  maxLength={80}
                  required
                />
              </label>

              <label className="block mb-6">
                <span className="text-sm font-bold mb-2 block" style={{ color: 'var(--gray-700)' }}>What do you want to be able to do?</span>
                <textarea
                  className="input-field min-h-28 resize-none"
                  placeholder="e.g. Present a 5-minute project pitch clearly and confidently"
                  value={goal}
                  onChange={(event) => setGoal(event.target.value)}
                  maxLength={240}
                  required
                />
              </label>

              <button type="submit" disabled={loading || !skill.trim() || !goal.trim()} className="btn-primary w-full flex items-center justify-center gap-2">
                {loading ? 'Finding relevant peers...' : 'Find a peer'}
                <ArrowRight className="w-5 h-5" />
              </button>
            </form>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto">
            <div className="mb-8 rounded-3xl border p-6 md:p-8" style={{ background: 'white', borderColor: 'var(--gray-300)' }}>
              <p className="text-xs font-bold uppercase tracking-widest mb-2" style={{ color: 'var(--green-700)' }}>Your learning goal</p>
              <h2 className="text-2xl font-bold mb-2" style={{ color: 'var(--gray-900)' }}>{learningJourney.skill}</h2>
              <p className="text-sm leading-6" style={{ color: 'var(--gray-700)' }}>{learningJourney.goal}</p>
            </div>

            {loading ? (
              <p className="py-8 text-center" style={{ color: 'var(--gray-500)' }}>Looking through available NEXUS skill offers...</p>
            ) : loadError ? (
              <div className="rounded-2xl border p-6 text-center" style={{ borderColor: 'var(--red-light)', color: 'var(--gray-700)' }}>
                <p className="mb-4">{loadError}</p>
                <button onClick={() => learningJourney && findPeerMatches(learningJourney.skill, learningJourney.goal)} className="btn-primary px-6">
                  Try again
                </button>
              </div>
            ) : peerMatches.length > 0 ? (
              <>
                <div className="flex items-end justify-between gap-4 mb-5">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--green-700)' }}>Peer recommendations</p>
                    <h2 className="text-2xl font-bold" style={{ color: 'var(--gray-900)' }}>Skill offers that could help</h2>
                  </div>
                  <span className="text-sm" style={{ color: 'var(--gray-500)' }}>{peerMatches.length} matches</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {peerMatches.map((peer) => (
                    <article key={peer.id} className="rounded-2xl border p-5 flex flex-col" style={{ borderColor: 'var(--gray-300)', background: 'white' }}>
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <p className="text-xs font-semibold" style={{ color: 'var(--green-700)' }}>{peer.category || 'NEXUS skill offer'}</p>
                        {peer.similarity !== null && (
                          <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--green-100)', color: 'var(--green-800)' }}>
                            {peer.similarity}% related
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-bold mb-1" style={{ color: 'var(--gray-900)' }}>{peer.title}</h3>
                      <p className="text-sm mb-3" style={{ color: 'var(--gray-500)' }}>
                        Offered by {peer.ownerName}
                      </p>
                      <div className="flex items-center gap-1.5 mb-3 text-sm" style={{ color: 'var(--gray-600)' }}>
                        <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                        {peer.ratingCount > 0 ? (
                          <span>
                            {Number(peer.rating).toFixed(1)} · {peer.ratingCount} {peer.ratingCount === 1 ? 'rating' : 'ratings'}
                          </span>
                        ) : (
                          <span>No ratings yet</span>
                        )}
                      </div>
                      <p className="text-sm leading-5 mb-5 mt-auto" style={{ color: 'var(--gray-700)' }}>{peer.description}</p>
                      <Link
                        to={`/browse?search=${encodeURIComponent(peer.title)}`}
                        className="btn-primary flex items-center justify-center gap-2 no-underline"
                      >
                        View peer offer
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <div className="rounded-3xl border p-6 md:p-8" style={{ borderColor: 'var(--gray-300)', background: 'white' }}>
                <Users className="w-7 h-7 mb-4" style={{ color: 'var(--green-700)' }} />
                <h2 className="text-xl font-bold mb-2" style={{ color: 'var(--gray-900)' }}>No close matches yet</h2>
                <p className="text-sm leading-6 mb-5" style={{ color: 'var(--gray-700)' }}>
                  {ownMatch
                    ? `Your own offer "${ownMatch.title}" matches this goal (${ownMatch.similarity}% related), but NEXUS cannot recommend your own skill back to you. Browse offers from other students to see what a learner with this goal would be shown.`
                    : 'Try a related topic or browse all current skill offers. New peer offers may be listed under a broader skill name.'}
                </p>


                <Link to="/browse" className="btn-primary inline-flex items-center justify-center gap-2 no-underline px-6">
                  Browse all skill offers
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

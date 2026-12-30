import { MATCHING } from '@/config/matching';
import { asShown, rankGroups, type MatchCandidate, type MatchContext, type MatchPerson } from '@/domain/matching';
import type { Artist, Block, Group, MatchReason, Plan, User } from '@/domain/models';

const STAMP = '2026-12-01T00:00:00.000Z';
const stamps = { createdAt: STAMP, updatedAt: STAMP };

const artist = (id: string, ...genres: string[]): Artist => ({ id, name: `Artist ${id}`, genres, ...stamps });
const ARTISTS = [artist('a', 'pop'), artist('b', 'rock'), artist('c', 'jazz'), artist('d', 'pop'), artist('e', 'folk'), artist('f', 'rock', 'jazz', 'pop')];

type Changes = { user?: Partial<User>; plan?: Partial<Plan> };

/** Someone who answered everything the same way as everyone else made here. */
function person(id: string, { user, plan }: Changes = {}): MatchPerson {
  return {
    user: {
      id, displayName: id, birthDate: '1997-06-15', homeCity: 'Manila', homeCountry: 'PH', languages: ['en'], photoUri: null, bio: '',
      style: 'front', favoriteArtistIds: ['a', 'b', 'c'], gender: null, verification: 'none', ...stamps, ...user,
    },
    plan: {
      id: `plan-${id}`, userId: id, concertId: 'show', status: 'active', ticketStatus: 'have', ticketSection: 'Floor',
      originCity: 'Manila', originCountry: 'PH', arrivalDate: '2027-03-13', departureDate: '2027-03-15',
      budget: { minor: 50000, currency: 'USD' }, needs: ['company'], room: null, ageRange: { min: 18, max: 99 }, ...stamps, ...plan,
    },
  };
}

/** Someone who skipped everything that can be skipped. */
const silent = (id: string) => person(id, {
  user: { languages: [], style: null, favoriteArtistIds: [], homeCountry: null },
  plan: { ticketSection: null, budget: null, originCity: 'Lyon', originCountry: null },
});

const candidate = (id: string, members: MatchPerson[], group: Partial<Group> = {}): MatchCandidate => ({
  group: { id, concertId: 'show', name: id, organizerId: members[0]?.user.id ?? 'x', maximumMembers: 6, status: 'forming', ...stamps, ...group },
  members,
});

const CONTEXT: MatchContext = { concertId: 'show', today: '2027-01-01', blocks: [], removedGroupIds: [], artists: ARTISTS };
const rank = (viewer: MatchPerson, candidates: MatchCandidate[], context: Partial<MatchContext> = {}) =>
  rankGroups(viewer, candidates, { ...CONTEXT, ...context });
const ids = (...args: Parameters<typeof rank>) => rank(...args).map((r) => r.groupId);

/** Two more people with the same answers: the ticket section only counts from three members. */
const three = (one: MatchPerson) => [one, ...['2', '3'].map((n) => ({ ...one, user: { ...one.user, id: one.user.id + n } }))];

/** Result for a viewer and one group made of these members, or of three who are all like the one given. */
function only(viewer: MatchPerson, first: MatchPerson, ...others: MatchPerson[]) {
  const members = others.length > 0 ? [first, ...others] : three(first);
  const [result] = rank(viewer, [candidate('g', members)]);
  if (!result) throw new Error('The group was removed');
  return result;
}
const kinds = (reasons: MatchReason[]) => reasons.map((r) => r.kind);
const { weights } = MATCHING;

describe('configuration', () => {
  it('has weights that add up to 100', () => {
    expect(Object.values(weights).reduce((sum, w) => sum + w, 0)).toBe(100);
  });
});

describe('groups that are never suggested', () => {
  const me = person('me');

  it('another concert', () => {
    expect(ids(me, [candidate('g', [person('p')], { concertId: 'other' })])).toEqual([]);
  });

  it('full or closed', () => {
    expect(ids(me, [
      candidate('full', [person('p')], { status: 'full' }),
      candidate('closed', [person('q')], { status: 'closed' }),
    ])).toEqual([]);
  });

  it('full by member count, even when the stored status is out of date', () => {
    const two = [person('p'), person('q')];
    expect(ids(me, [candidate('g', two, { status: 'open', maximumMembers: 2 })])).toEqual([]);
    expect(ids(me, [candidate('g', two, { status: 'open', maximumMembers: 3 })])).toEqual(['g']);
    const six = ['1', '2', '3', '4', '5', '6'].map((id) => person(id));
    expect(ids(me, [candidate('g', six, { status: 'open', maximumMembers: 9 })])).toEqual([]);
  });

  it('empty, or already joined by the viewer', () => {
    expect(ids(me, [candidate('empty', []), candidate('mine', [person('p'), me])])).toEqual([]);
  });

  it('a block with any member, in either direction', () => {
    const block = (blockerId: string, blockedId: string): Block => ({ id: 'b', blockerId, blockedId, ...stamps });
    const groups = [candidate('g', [person('p'), person('q')])];
    expect(ids(me, groups, { blocks: [block('me', 'q')] })).toEqual([]);
    expect(ids(me, groups, { blocks: [block('q', 'me')] })).toEqual([]);
    expect(ids(me, groups, { blocks: [block('p', 'q'), block('me', 'stranger')] })).toEqual(['g']);
  });

  it('a group that removed the viewer', () => {
    expect(ids(me, [candidate('g', [person('p')]), candidate('h', [person('q')])], { removedGroupIds: ['g'] })).toEqual(['h']);
  });
});

describe('age ranges', () => {
  // On 2027-01-01 everybody made by person() is 29.
  const wants = (min: number, max: number) => ({ plan: { ageRange: { min, max } } });

  it('work both ways', () => {
    expect(ids(person('me', wants(30, 40)), [candidate('g', [person('p')])])).toEqual([]);
    expect(ids(person('me'), [candidate('g', [person('p', wants(30, 40))])])).toEqual([]);
  });

  it('include both ends', () => {
    expect(ids(person('me', wants(29, 29)), [candidate('g', [person('p', wants(29, 29))])])).toEqual(['g']);
  });

  it('count for every member', () => {
    expect(ids(person('me'), [candidate('g', [person('p'), person('q', wants(18, 28))])])).toEqual([]);
  });

  it('use the age on the given day', () => {
    const me = person('me', { user: { birthDate: '1997-01-02' } });
    const groups = [candidate('g', [person('p', wants(30, 40))])];
    expect(ids(me, groups, { today: '2027-01-01' })).toEqual([]);
    expect(ids(me, groups, { today: '2027-01-02' })).toEqual(['g']);
  });
});

describe('rooms', () => {
  type Room = NonNullable<Plan['room']>;
  const sleeper = (id: string, type: Room['type'], gender: Room['gender'] = 'any', self: User['gender'] = null) =>
    person(id, { user: { gender: self }, plan: { needs: ['room'], room: { type, gender } } });
  const fits = (me: MatchPerson, ...members: MatchPerson[]) => ids(me, [candidate('g', members)]).length === 1;

  it('someone who needs a roommate needs one compatible member, not all', () => {
    const me = sleeper('me', 'own_bed');
    expect(fits(me, person('p'))).toBe(false);
    expect(fits(me, sleeper('p', 'own_room'))).toBe(false);
    expect(fits(me, person('p'), sleeper('q', 'own_bed'))).toBe(true);
  });

  it('own bed and shared bed fit each other', () => {
    for (const mine of ['own_bed', 'shared_bed'] as const) {
      for (const theirs of ['own_bed', 'shared_bed'] as const) expect(fits(sleeper('me', mine), sleeper('p', theirs))).toBe(true);
    }
  });

  it('a private room, or no room, needs no partner', () => {
    expect(fits(sleeper('me', 'own_room'), person('p'))).toBe(true);
    expect(fits(person('me'), sleeper('p', 'own_bed'))).toBe(true);
  });

  it('"same gender only" on either side needs two given and equal answers', () => {
    expect(fits(sleeper('me', 'own_bed', 'same_only', 'woman'), sleeper('p', 'own_bed', 'any', 'woman'))).toBe(true);
    expect(fits(sleeper('me', 'own_bed', 'any', 'woman'), sleeper('p', 'own_bed', 'same_only', 'woman'))).toBe(true);
    expect(fits(sleeper('me', 'own_bed', 'same_only', 'woman'), sleeper('p', 'own_bed', 'any', 'man'))).toBe(false);
    expect(fits(sleeper('me', 'own_bed', 'any', 'woman'), sleeper('p', 'own_bed', 'same_only', 'nonbinary'))).toBe(false);
  });

  it('never guesses a gender that was not given', () => {
    expect(fits(sleeper('me', 'own_bed', 'same_only', 'woman'), sleeper('p', 'own_bed'))).toBe(false);
    expect(fits(sleeper('me', 'own_bed'), sleeper('p', 'own_bed', 'same_only', 'woman'))).toBe(false);
    expect(fits(sleeper('me', 'own_bed', 'same_only'), sleeper('p', 'own_bed', 'same_only'))).toBe(false);
  });
});

describe('score', () => {
  const lost = (viewer: MatchPerson, member: MatchPerson) => 100 - only(viewer, member).score;

  it('is 100 when everything matches', () => {
    expect(only(person('me'), person('p'), person('q'), person('r'))).toMatchObject({ score: 100, isClose: true });
  });

  it('is only half of the section when everything was answered and nothing matches', () => {
    const opposite = person('p', {
      user: { languages: ['ja'], style: 'back', favoriteArtistIds: ['e'] },
      plan: { ticketSection: 'Balcony', originCity: 'Tokyo', originCountry: 'JP', budget: { minor: 500000, currency: 'USD' } },
    });
    expect(only(person('me'), opposite)).toEqual({ groupId: 'g', score: Math.round(weights.section / 2), isClose: false, reasons: [] });
  });

  it('puts the same city above the same country above another country', () => {
    const from = (originCity: string, originCountry: string) => person(originCity, { plan: { originCity, originCountry } });
    expect(ids(person('me'), [
      candidate('abroad', [from('Tokyo', 'JP')]), candidate('country', [from('Cebu', 'PH')]), candidate('city', [from('Manila', 'PH')]),
    ])).toEqual(['city', 'country', 'abroad']);
  });

  it('compares cities by name and country, whatever the case or Unicode form', () => {
    const from = (id: string, originCity: string, originCountry: string | null) => person(id, { plan: { originCity, originCountry } });
    expect(lost(from('me', 'S\u00E3o Paulo', 'BR'), from('p', ' SA\u0303O  PAULO ', 'BR'))).toBe(0);
    expect(lost(from('me', 'Paris', 'FR'), from('p', 'Paris', 'US'))).toBe(weights.travel);
    expect(lost(from('me', 'Paris', 'FR'), from('p', 'Paris', null))).toBe(0);
    // Another city in an unknown country is an unanswered question.
    expect(only(from('me', 'Paris', 'FR'), from('p', 'Lyon', null)).score).toBe(Math.round(100 - weights.travel / 2));
  });

  it('ignores case and spacing in the section', () => {
    const seat = (id: string, ticketSection: string | null) => person(id, { plan: { ticketSection } });
    expect(lost(seat('me', 'Block 12'), seat('p', ' block12 '))).toBe(0);
  });

  it('never tells a section that fewer than two of three members share', () => {
    const seat = (id: string, ticketSection: string | null) => person(id, { plan: { ticketSection } });
    const seen = (mine: string | null, ...sections: (string | null)[]) => only(seat('me', mine), seat('p0', sections[0] ?? null), ...sections.slice(1).map((s, i) => seat(`p${i + 1}`, s)));
    const told = seen('Floor', 'Floor', 'Floor', 'Balcony');
    expect(told.score).toBe(100);
    expect(kinds(told.reasons)).toContain('same_section');
    // The same answer whether it is right for one member, for none, or was never given.
    const untold = seen('Floor', 'Balcony', 'Row 1', null);
    expect(untold.score).toBe(Math.round(100 - weights.section / 2));
    expect(kinds(untold.reasons)).not.toContain('same_section');
    for (const result of [seen('Floor', 'Floor', 'Balcony', null), seen('Floor', 'Floor', 'Floor'), seen('Floor', 'Row 1', 'Row 2'), seen(null, null, null, null)]) {
      expect(result).toEqual(untold);
    }
  });

  it('gives half for a neighboring style and nothing further away', () => {
    const likes = (id: string, style: User['style']) => person(id, { user: { style } });
    const half = Math.round(100 - weights.style / 2);
    expect(only(likes('me', 'front'), likes('p', 'crowd')).score).toBe(half);
    expect(only(likes('me', 'back'), likes('p', 'seated')).score).toBe(half);
    expect(only(likes('me', 'crowd'), likes('p', 'seated')).score).toBe(half);
    expect(lost(likes('me', 'front'), likes('p', 'seated'))).toBe(weights.style);
    expect(lost(likes('me', 'front'), likes('p', 'back'))).toBe(weights.style);
  });

  it('counts shared artists and the genres they do not already cover', () => {
    const fan = (id: string, ...favoriteArtistIds: string[]) => person(id, { user: { favoriteArtistIds } });
    const third = weights.music / MATCHING.musicFullAt;
    expect(lost(fan('me', 'a', 'b', 'c'), fan('p', 'a', 'b', 'c'))).toBe(0);
    // One shared artist; their genre is not counted again.
    expect(lost(fan('me', 'a'), fan('p', 'a'))).toBe(third * 2);
    // Different artists, one shared genre.
    expect(lost(fan('me', 'a'), fan('p', 'd'))).toBe(third * 2);
    // Different artists, three shared genres.
    expect(lost(fan('me', 'a', 'b', 'c'), fan('p', 'f'))).toBe(0);
    expect(lost(fan('me', 'a'), fan('p', 'e'))).toBe(weights.music);
    // An artist missing from the list neither crashes nor loses the match.
    expect(lost(fan('me', 'gone'), fan('p', 'gone'))).toBe(third * 2);
  });

  it('needs one shared language', () => {
    const speaks = (id: string, ...languages: string[]) => person(id, { user: { languages } });
    expect(lost(speaks('me', 'en', 'ja'), speaks('p', 'ja'))).toBe(0);
    expect(lost(speaks('me', 'en'), speaks('p', 'ja'))).toBe(weights.language);
  });

  it('averages every factor over the members', () => {
    const abroad = person('q', { plan: { originCity: 'Tokyo', originCountry: 'JP' } });
    const abroadToo = { ...abroad, user: { ...abroad.user, id: 'r' } };
    expect(only(person('me'), person('p'), person('s'), abroad, abroadToo).score).toBe(Math.round(100 - weights.travel / 2));
  });
});

describe('budget', () => {
  const pays = (id: string, minor: number, currency = 'USD') => person(id, { plan: { budget: { minor, currency } } });
  /** Points lost on a 0 to 20 scale, rounded with the score. */
  const points = (mine: MatchPerson, theirs: MatchPerson) => only(mine, theirs).score - (100 - weights.budget);

  it('is full up to 15%, falls in a straight line, and is 0 from 60%', () => {
    expect(points(pays('me', 10000), pays('p', 10000))).toBe(20);
    expect(points(pays('me', 10000), pays('p', 6800))).toBe(12);
    expect(points(pays('me', 10000), pays('p', 4700))).toBe(3);
    expect(points(pays('me', 10000), pays('p', 3300))).toBe(0);
    expect(points(pays('me', 10000), pays('p', 1))).toBe(0);
    // 680 pounds are about 872 dollars: 13% less than 1,000.
    expect(points(pays('me', 100000), pays('p', 68000, 'GBP'))).toBe(20);
  });

  it('counts as the step at or below it, so that trying amounts does not tell the real one', () => {
    for (const [from, to] of [[1000, 1499], [33000, 46999], [68000, 99999], [100000, 149999]] as const) {
      for (const mine of [15000, 47000, 100000]) {
        expect(points(pays('me', mine), pays('p', from))).toBe(points(pays('me', mine), pays('p', to)));
      }
    }
    expect(points(pays('me', 47000), pays('p', 47000))).toBe(20);
    expect(points(pays('me', 47000), pays('p', 46999))).toBeLessThan(20);
    // Too small to round.
    expect(points(pays('me', 9), pays('p', 7))).toBeLessThan(20);
  });

  it('is the same from both sides', () => {
    for (const other of [8400, 6250, 4100]) {
      expect(points(pays('me', 10000), pays('p', other))).toBe(points(pays('me', other), pays('p', 10000)));
    }
    expect(points(pays('me', 9000, 'JPY'), pays('p', 10000, 'USD'))).toBe(points(pays('me', 10000, 'USD'), pays('p', 9000, 'JPY')));
  });

  it('compares different currencies by value, not by number', () => {
    // 75,000 yen is 500 dollars; 500 yen is not.
    expect(points(pays('me', 50000, 'USD'), pays('p', 75000, 'JPY'))).toBe(20);
    expect(points(pays('me', 50000, 'USD'), pays('p', 50000, 'JPY'))).toBeLessThan(20);
    expect(points(pays('me', 50000, 'USD'), pays('p', 500, 'JPY'))).toBe(0);
    expect(points(pays('me', 153500, 'KWD'), pays('p', 75000, 'JPY'))).toBe(20);
  });

  it('treats a missing rate as unanswered, but still compares the same currency', () => {
    expect(points(pays('me', 50000, 'USD'), pays('p', 50000, 'CHF'))).toBe(10);
    expect(points(pays('me', 50000, 'CHF'), pays('p', 50000, 'CHF'))).toBe(20);
    expect(points(pays('me', 50000, 'CHF'), pays('p', 5000, 'CHF'))).toBe(0);
  });

  it('copes with a budget of zero', () => {
    expect(points(pays('me', 0), pays('p', 0))).toBe(20);
    expect(points(pays('me', 0), pays('p', 10000))).toBe(0);
  });
});

describe('unanswered questions', () => {
  it('score half on either side, and never crash', () => {
    const half = { groupId: 'g', score: 50, isClose: true, reasons: [] };
    expect(only(person('me'), silent('p'))).toEqual(half);
    expect(only(silent('me'), person('p'))).toEqual(half);
    // Two silent people still share a city.
    expect(only(silent('me'), silent('p')).score).toBe(Math.round(50 + weights.travel / 2));
  });
});

describe('close matches', () => {
  // The same budget and country, half for the section, nothing else: exactly 40.
  const base: Changes = { user: { favoriteArtistIds: ['e'], style: 'back', languages: ['ja'] }, plan: { originCity: 'Cebu', ticketSection: 'Balcony' } };

  it('start at 40; below that the group is still listed', () => {
    expect(only(person('me'), person('p', base))).toMatchObject({ score: 40, isClose: true });
    const lower = person('p', { ...base, plan: { ...base.plan, budget: { minor: 33000, currency: 'USD' } } });
    expect(only(person('me'), lower)).toMatchObject({ score: 33, isClose: false });
  });
});

describe('order', () => {
  const me = person('me');

  it('breaks ties by fewest open spots, then oldest group, then id', () => {
    const groups = [
      candidate('z', [person('1')], { createdAt: '2026-11-02T00:00:00.000Z' }),
      candidate('b', [person('2')], { createdAt: '2026-11-03T00:00:00.000Z' }),
      candidate('a', [person('3')], { createdAt: '2026-11-03T00:00:00Z' }),
      candidate('small', [person('4')], { maximumMembers: 3, createdAt: '2026-11-09T00:00:00.000Z' }),
    ];
    expect(ids(me, groups)).toEqual(['small', 'z', 'a', 'b']);
  });

  it('uses the exact score, not the rounded one', () => {
    const pays = (id: string, minor: number, currency = 'USD') => person(id, { plan: { budget: { minor, currency } } });
    const viewer = pays('me', 100000);
    // About 756 and 758 dollars.
    const result = rank(viewer, [
      candidate('a', [pays('p', 68000, 'EUR')], { createdAt: '2026-01-01T00:00:00.000Z' }), candidate('b', [pays('q', 100000, 'SGD')]),
    ]);
    expect(result.map((r) => [r.groupId, r.score])).toEqual([['b', 88], ['a', 88]]);
  });

  it('does not depend on the order of groups, members or artists', () => {
    const cast = [
      silent('1'), person('2', { user: { favoriteArtistIds: ['a'] } }), person('3', { user: { favoriteArtistIds: ['f', 'b'], style: 'crowd' } }),
      person('4', { plan: { originCity: 'Cebu', budget: { minor: 41000, currency: 'EUR' } } }), person('5', { user: { languages: ['ja'] } }),
    ];
    const groups = [
      candidate('g1', cast), candidate('g2', [...cast].reverse()), candidate('g3', cast.slice(1, 4)), candidate('g4', cast.slice(2)), candidate('g5', [silent('6')]),
    ];
    const expected = rank(me, groups);
    expect(expected).toHaveLength(5);
    const turned = groups.map((g) => ({ ...g, members: [...g.members].reverse() })).reverse();
    expect(rank(me, turned, { artists: [...ARTISTS].reverse() })).toEqual(expected);
    // Same people, so an exact tie that only the id can settle.
    expect(expected.findIndex((r) => r.groupId === 'g2')).toBe(expected.findIndex((r) => r.groupId === 'g1') + 1);
  });

  it('does not change what it was given', () => {
    const groups = [candidate('b', [silent('p')]), candidate('a', [person('q')])];
    const before = JSON.stringify(groups);
    rank(me, groups);
    expect(JSON.stringify(groups)).toBe(before);
  });
});

describe('every combination of answers', () => {
  it('stays between 0 and 100 with at most 3 reasons', () => {
    const variants: Changes[] = [];
    for (const style of [null, 'front', 'back'] as const) {
      for (const favoriteArtistIds of [[], ['a'], ['a', 'b', 'c', 'd', 'e', 'f']]) {
        for (const budget of [null, { minor: 0, currency: 'USD' }, { minor: 90000, currency: 'JPY' }, { minor: 5, currency: 'CHF' }]) {
          for (const originCountry of [null, 'PH', 'JP']) variants.push({ user: { style, favoriteArtistIds }, plan: { budget, originCountry } });
        }
      }
    }
    const groups = variants.map((v, i) => candidate(`g${i}`, [person(`p${i}`, v), silent(`s${i}`)]));
    for (const [i, v] of variants.entries()) {
      if (i % 5 !== 0) continue;
      const results = rank(person('me', v), groups);
      expect(results).toHaveLength(groups.length);
      const bad = results.filter((r) => !(r.score >= 0 && r.score <= 100 && Number.isInteger(r.score) && r.reasons.length <= 3));
      expect(bad).toEqual([]);
    }
  });
});

describe('reasons', () => {
  const far: Changes['plan'] = { originCity: 'Tokyo', originCountry: 'JP' };

  it('are the three strongest, in a fixed order', () => {
    expect(only(person('me'), person('p')).reasons).toEqual([
      { kind: 'same_city', city: 'Manila' }, { kind: 'similar_budget' }, { kind: 'same_section', section: 'Floor' },
    ]);
  });

  it('move on to the next factors when the stronger ones do not match', () => {
    const member = person('p', { plan: { ...far, budget: null, ticketSection: null } });
    expect(only(person('me'), member).reasons).toEqual([
      { kind: 'shared_artists', names: ['Artist a', 'Artist b', 'Artist c'] }, { kind: 'same_style', style: 'front' }, { kind: 'shared_language', language: 'en' },
    ]);
  });

  it('put the bigger contribution first', () => {
    // 330 euros against 470 dollars is worth almost 17 points, which still beats a full 15.
    const pays = (currency: string) => person('p', { plan: { ...far, budget: { minor: 33000, currency } } });
    expect(kinds(only(person('me'), pays('EUR')).reasons)).toEqual(['similar_budget', 'same_section', 'shared_artists']);
    // Under three quarters of its points: no reason at all. The others have 15 each, and the fixed factor order decides.
    expect(kinds(only(person('me'), pays('USD')).reasons)).toEqual(['same_section', 'shared_artists', 'same_style']);
  });

  it('do not appear for half points', () => {
    expect(kinds(only(person('me'), person('p', { plan: { originCity: 'Cebu' } })).reasons)).not.toContain('same_country');
  });

  it('name the country when members come from several of its cities', () => {
    const result = only(person('me'), person('p'), person('q', { plan: { originCity: 'Cebu' } }));
    expect(result.reasons).toContainEqual({ kind: 'same_country', country: 'PH' });
    expect(kinds(result.reasons)).not.toContain('same_city');
  });

  it('mention genres when no artist is shared', () => {
    const me = person('me', { plan: { budget: null, ticketSection: null } });
    expect(only(me, person('p', { user: { favoriteArtistIds: ['f'] } })).reasons)
      .toContainEqual({ kind: 'shared_genres', genres: ['pop', 'rock', 'jazz'] });
  });

  it('name the most widely shared artists first', () => {
    const fan = (id: string, ...favoriteArtistIds: string[]) => person(id, { user: { favoriteArtistIds }, plan: { budget: null, ticketSection: null } });
    const { reasons } = only(fan('me', 'a', 'b', 'c', 'e'), fan('p', 'a', 'b', 'c', 'e'), fan('q', 'b', 'c', 'e'));
    expect(reasons).toContainEqual({ kind: 'shared_artists', names: ['Artist b', 'Artist c', 'Artist e'] });
  });

  it('never carry a budget, an age, a birth date, a gender or a nationality', () => {
    const secret: Changes = {
      user: { gender: 'nonbinary', homeCountry: 'IS', homeCity: 'Akureyri', birthDate: '1991-02-03' },
      plan: { budget: { minor: 51234, currency: 'USD' } },
    };
    const text = JSON.stringify([
      only(person('me', secret), person('p', secret)), only(person('me', secret), person('p', { ...secret, plan: { ...secret.plan, ...far } })),
    ]);
    for (const hidden of ['nonbinary', 'IS', 'Akureyri', '1991', '51234', '512', 'USD', 'birth', 'gender', '35']) expect(text).not.toContain(hidden);
  });

  it('ignore the home country: travelling from the same place is what counts', () => {
    const a = only(person('me'), person('p'));
    expect(only(person('me', { user: { homeCountry: 'IS' } }), person('p', { user: { homeCountry: 'JP' } }))).toEqual(a);
  });
});

describe('details that a member hides', () => {
  const me = person('me');
  const all = { showHomeCity: true, showPhoto: true, showFavoriteArtists: true };
  const unanswered = person('p', { user: { favoriteArtistIds: [] }, plan: { originCity: '', originCountry: null } });

  it('are never named, and count exactly like a question that was not answered', () => {
    expect(kinds(only(me, person('p')).reasons)).toContain('same_city');
    const hidden = only(me, asShown(person('p'), { ...all, showHomeCity: false, showFavoriteArtists: false }));
    for (const kind of ['same_city', 'same_country', 'shared_artists', 'shared_genres']) expect(kinds(hidden.reasons)).not.toContain(kind);
    expect(hidden).toEqual(only(me, unanswered));
  });

  it('leave out where they travel from, unless it is the home city or country on their profile', () => {
    const from = (originCity: string, originCountry: string | null) => asShown(person('p', { plan: { originCity, originCountry } }), all).plan;
    expect(from(' MANILA', 'PH')).toMatchObject({ originCity: ' MANILA', originCountry: 'PH' });
    expect(from('Cebu', 'PH')).toMatchObject({ originCity: '', originCountry: 'PH' });
    expect(from('Tokyo', 'JP')).toMatchObject({ originCity: '', originCountry: null });
  });

  it('do not change with what is really behind them', () => {
    const secret = { ...all, showHomeCity: false, showFavoriteArtists: false };
    const elsewhere = person('p', { user: { favoriteArtistIds: ['e'] }, plan: { originCity: 'Lyon', originCountry: 'FR' } });
    expect(only(me, asShown(elsewhere, secret))).toEqual(only(me, asShown(person('p'), secret)));
  });

  it('are hidden one by one, and a hidden photo changes nothing', () => {
    expect(kinds(only(me, asShown(person('p'), { ...all, showFavoriteArtists: false })).reasons)).toContain('same_city');
    expect(asShown(person('p'), { ...all, showPhoto: false })).toEqual(person('p'));
  });
});

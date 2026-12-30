import type { Membership, PlanInput, Reaction } from '@/domain/models';

type Need = 'company' | 'ride';
type Room = NonNullable<PlanInput['room']>;

/** `usd` is a rough level in US dollars; the builder turns it into a round sum in the person's own currency. */
export type Trip = readonly [
  user: number, ticket: PlanInput['ticketStatus'], section: string | null, usd: number | null, needs: Need[], room?: Room,
];

const C: Need[] = ['company'];
const CR: Need[] = ['company', 'ride'];
const OWN_ROOM: Room = { type: 'own_room', gender: 'any' };
const OWN_BED: Room = { type: 'own_bed', gender: 'any' };
const OWN_BED_SAME: Room = { type: 'own_bed', gender: 'same_only' };
const SHARED_BED_SAME: Room = { type: 'shared_bed', gender: 'same_only' };

type SeedGroup = { concert: number; name: string; max: number; ages: [min: number, max: number]; members: Trip[] };

/** Twenty-six groups in id order. The first member of each is its organizer. */
export const GROUPS: readonly SeedGroup[] = [
  // The featured concert: five groups that differ in origin, budget, section, style and language.
  {
    concert: 6, name: 'Manila front rail', max: 6, ages: [18, 49],
    members: [[1, 'have', 'Floor', 110, CR], [2, 'have', 'Floor', 120, CR, OWN_BED], [3, 'buying', 'Floor', 100, CR]],
  },
  {
    concert: 6, name: 'Singapore to Manila weekend', max: 5, ages: [18, 44],
    members: [
      [4, 'have', 'Lower box', 520, C, OWN_BED], [5, 'have', 'Lower box', 560, CR, OWN_BED],
      [6, 'buying', 'Lower box', 480, C, OWN_BED], [7, 'have', 'Lower box', 300, CR],
    ],
  },
  {
    concert: 6, name: '서울 · 大阪 → Manila', max: 4, ages: [18, 39],
    members: [[8, 'have', 'VIP seats', 1300, C, OWN_BED_SAME], [9, 'have', 'VIP seats', 1400, C, OWN_BED_SAME]],
  },
  {
    concert: 6, name: 'Good seats, no rush', max: 6, ages: [18, 69],
    members: [
      [10, 'have', 'Upper box', 2100, C, OWN_ROOM], [11, 'buying', 'Lower box', 900, CR, OWN_BED],
      [12, 'have', 'Upper box', 1700, C, OWN_ROOM], [13, 'unsure', null, null, C],
      [14, 'have', 'Upper box', 1900, CR],
    ],
  },
  {
    concert: 6, name: 'Six umbrellas', max: 6, ages: [18, 54],
    members: [
      [15, 'have', 'Floor', 260, CR, OWN_BED], [16, 'have', 'Floor', 700, CR, SHARED_BED_SAME],
      [17, 'have', 'Floor', 1250, C, OWN_BED], [18, 'have', 'Floor', 1300, C, OWN_BED],
      [19, 'have', 'Floor', 1500, CR, SHARED_BED_SAME], [20, 'have', 'Lower box', 800, C],
    ],
  },
  {
    concert: 1, name: 'Satellites over London', max: 6, ages: [18, 49],
    members: [
      [21, 'have', 'Standing', 90, C], [22, 'have', 'Standing', 80, C],
      [23, 'have', 'Standing', 420, CR, OWN_BED], [24, 'have', 'Balcony', 480, C, OWN_ROOM],
    ],
  },
  {
    // The organizer lowered the maximum, so three people already fill it.
    concert: 2, name: '月面ピクニック', max: 3, ages: [18, 44],
    members: [[26, 'have', 'Block 12', 130, CR], [25, 'have', 'Block 12', 110, C], [27, 'have', 'Block 12', 1800, CR, OWN_ROOM]],
  },
  {
    concert: 3, name: 'Umbrellas in the yard', max: 6, ages: [18, 54],
    members: [[28, 'have', 'General admission', 90, C], [29, 'buying', 'General admission', 380, CR, OWN_BED]],
  },
  { concert: 4, name: 'Hamburg to Berlin by train', max: 4, ages: [18, 49], members: [[30, 'have', 'Standing', 260, CR, OWN_BED]] },
  {
    concert: 5, name: '우체국 앞에서 만나요', max: 6, ages: [18, 44],
    members: [
      [31, 'have', 'Standing A', 120, C], [32, 'have', 'Standing A', 140, CR], [33, 'buying', 'Standing A', 110, CR],
      [34, 'have', 'Standing B', 450, C, OWN_BED_SAME], [35, 'have', 'Standing A', 1600, C, OWN_BED_SAME],
    ],
  },
  {
    concert: 7, name: 'Farol aceso', max: 4, ages: [18, 49],
    members: [[36, 'have', 'Pista', 90, C], [37, 'have', 'Pista', 280, CR, OWN_BED], [38, 'buying', 'Pista', 80, CR]],
  },
  {
    concert: 8, name: 'Vantablue at the Heron', max: 6, ages: [18, 54],
    members: [[39, 'have', 'Balcony', 300, C, OWN_ROOM], [40, 'have', 'Standing', 420, CR, OWN_BED], [41, 'have', 'Standing', 90, C]],
  },
  {
    concert: 9, name: 'Engranes de azafrán', max: 6, ages: [18, 44],
    members: [[42, 'have', 'General', 240, CR, OWN_BED], [43, 'have', 'General', 80, C]],
  },
  {
    concert: 10, name: 'Moths to the pavilion', max: 6, ages: [25, 59],
    members: [
      [44, 'have', 'General admission', 110, CR], [45, 'have', 'General admission', 520, C, OWN_ROOM],
      [46, 'have', 'General admission', 120, C], [47, 'buying', 'General admission', 480, CR, OWN_BED],
    ],
  },
  {
    concert: 11, name: 'Three days of songs, tents and very loud umbrellas', max: 6, ages: [18, 59],
    members: [
      [48, 'have', 'Camping', 220, CR], [49, 'have', 'Day pass', 200, CR], [50, 'have', 'Camping', 380, C, OWN_BED],
      [51, 'buying', 'Day pass', 1100, C, OWN_BED], [52, 'have', 'Day pass', 1700, C, OWN_ROOM],
    ],
  },
  // More groups for concerts that already have one, so fans can choose. Members come from people without a plan for that concert.
  {
    concert: 1, name: 'Balcony and biscuits', max: 4, ages: [25, 54],
    members: [[40, 'have', 'Balcony', 380, C, OWN_BED], [14, 'have', 'Balcony', 240, C], [39, 'buying', 'Balcony', 260, CR, OWN_ROOM]],
  },
  {
    concert: 2, name: 'First time in Tokyo', max: 5, ages: [18, 39],
    members: [[34, 'have', 'Block 9', 340, CR, OWN_BED], [16, 'have', 'Block 9', 420, CR, OWN_BED], [9, 'buying', 'Block 10', 300, C]],
  },
  {
    concert: 3, name: 'Slow folk, good coffee', max: 5, ages: [25, 59],
    members: [[10, 'have', 'General admission', 900, C, OWN_ROOM], [35, 'have', 'General admission', 450, CR, OWN_BED], [55, 'buying', null, 600, C]],
  },
  {
    concert: 4, name: 'Berlin until sunrise', max: 6, ages: [18, 44],
    members: [[17, 'have', 'Standing', 80, C], [23, 'have', 'Standing', 350, CR, OWN_BED], [22, 'buying', 'Standing', 400, CR, OWN_BED]],
  },
  {
    concert: 5, name: 'Light stick lane', max: 4, ages: [18, 39],
    members: [[8, 'have', 'Standing B', 100, C], [20, 'have', 'Standing B', 520, CR, OWN_BED_SAME]],
  },
  {
    concert: 7, name: 'Cumbia hasta tarde', max: 5, ages: [18, 44],
    members: [[19, 'have', 'Pista', 700, CR, OWN_BED], [43, 'buying', 'Pista', 650, C, OWN_BED], [42, 'have', 'Pista', 620, CR, OWN_BED]],
  },
  {
    concert: 9, name: 'Tacos before the show', max: 4, ages: [18, 39],
    members: [[36, 'have', 'General', 800, C, OWN_BED], [55, 'have', 'General', 380, CR, OWN_BED]],
  },
  {
    concert: 12, name: 'Early train, front row', max: 4, ages: [18, 39],
    members: [[2, 'have', 'Block 1', 700, CR, OWN_BED], [54, 'buying', 'Block 1', 900, CR, OWN_BED_SAME], [16, 'have', 'Block 2', 480, C, OWN_BED]],
  },
  {
    concert: 12, name: 'Seats and a quiet dinner', max: 5, ages: [18, 44],
    members: [[26, 'have', 'Block 12', 110, C], [20, 'have', 'Block 12', 100, C], [5, 'have', 'Block 11', 950, C, OWN_ROOM]],
  },
  // One concert, two groups with a different idea of a good evening.
  {
    concert: 21, name: 'Front row friends', max: 5, ages: [18, 44],
    members: [[61, 'have', 'Floor', 90, CR], [62, 'have', 'Floor', 100, C], [63, 'buying', 'Floor', 220, CR, OWN_BED]],
  },
  {
    concert: 21, name: 'Chill seats', max: 6, ages: [18, 49],
    members: [[64, 'have', 'Lower box', 150, C], [65, 'have', 'Lower box', 520, C, OWN_BED], [66, 'have', 'Upper box', 240, CR, OWN_BED]],
  },
];

/** Plans of people who have no group for that concert. */
export const SOLO_TRIPS: readonly (readonly [concert: number, ...trip: Trip])[] = [
  [6, 53, 'buying', 'Lower box', 1100, C, OWN_BED], [6, 54, 'have', 'Lower box', 650, CR, OWN_BED_SAME],
  [6, 55, 'have', 'Floor', 1500, C, OWN_BED], [6, 56, 'have', 'Floor', 90, CR], [6, 60, 'unsure', null, 420, CR, SHARED_BED_SAME],
  [1, 57, 'have', 'Standing', 1300, C, OWN_ROOM], [1, 58, 'have', 'Standing', 100, C],
  [2, 8, 'buying', null, 500, C], [2, 20, 'have', 'Block 12', 120, C],
  [3, 57, 'have', 'General admission', 700, CR, OWN_BED],
  [4, 52, 'have', 'Standing', 90, C], [4, 59, 'buying', 'Standing', 480, C, OWN_BED],
  [5, 16, 'have', 'Standing B', 190, CR], [5, 60, 'have', 'Standing A', 700, C, SHARED_BED_SAME],
  [8, 58, 'have', 'Standing', 90, C],
  [9, 19, 'have', 'General', 90, C],
  [10, 12, 'have', 'General admission', 450, C, OWN_ROOM],
  [11, 18, 'unsure', null, 1500, C, OWN_BED], [11, 59, 'buying', 'Camping', 1200, C],
  [12, 9, 'have', 'Block 4', 280, CR], [12, 25, 'have', 'Block 4', 110, C], [12, 34, 'buying', null, 350, C, OWN_BED],
  [13, 8, 'have', 'Seated R', 130, C], [13, 31, 'have', 'Standing A', 120, C], [13, 60, 'buying', 'Standing A', 720, C, OWN_BED],
  [14, 17, 'have', 'Weekend pass', 180, C], [14, 30, 'have', 'Weekend pass', 340, CR, OWN_BED], [14, 59, 'unsure', null, null, C],
  [15, 28, 'have', 'Balcony', 100, C], [15, 55, 'buying', 'General admission', 750, C, OWN_BED],
  [16, 12, 'buying', 'General admission', 420, CR], [16, 44, 'have', 'General admission', 100, C],
  [17, 1, 'buying', 'Floor', 110, CR], [17, 3, 'buying', null, 90, CR], [17, 56, 'unsure', null, 100, C],
  [18, 19, 'have', 'General', 80, C], [18, 42, 'buying', 'General', 260, CR, OWN_BED],
  [19, 36, 'unsure', null, 90, C],
  [20, 21, 'have', 'Standing', 80, C], [20, 39, 'have', 'Balcony', 260, C, OWN_ROOM], [20, 58, 'have', 'Standing', 90, C],
];

/** Memberships other than confirmed members. Each person has a plan for that group's concert. */
export const OTHER_MEMBERSHIPS: readonly (readonly [group: number, user: number, status: Membership['status'], note: string])[] = [
  [2, 54, 'requested', 'Hi! I land on the same morning as you and would love to share a ride from the airport.'],
  [6, 57, 'requested', 'Coming over from Vancouver. I know the setlist by heart.'],
  [5, 55, 'waitlisted', 'If a spot opens up, I would love to join.'],
  [6, 58, 'left', ''],
];

/** Blocks between made-up people: who blocked, who is blocked. */
export const BLOCKS: readonly (readonly [blocker: number, blocked: number])[] = [[21, 58], [53, 10], [16, 56]];

/** In time order within each group. No relative day words, because the concert dates move forward with time. */
export const MESSAGES: readonly (readonly [
  group: number, user: number, daysAgo: number, time: string, text: string,
  extra?: { pinned?: true; reactions?: readonly (readonly [user: number, emoji: Reaction])[] },
])[] = [
  [1, 1, 7, '10:05', 'Hello! Who already has a floor ticket?'],
  [1, 2, 7, '10:20', 'Me. I can bring the big umbrella for the queue.', { reactions: [[1, '😂'], [3, '❤️']] }],
  [1, 3, 6, '03:15', 'Bibili pa lang ako ng ticket. Floor din!'],
  [2, 4, 7, '02:10', 'Welcome everyone. Shall we aim for a hotel near the venue?'],
  [2, 5, 7, '02:45', 'Yes please. I would rather walk back than look for a ride at midnight.'],
  [2, 7, 6, '11:30', 'I come from Cebu, so I can meet you at the airport.'],
  [2, 6, 5, '04:05', 'Still waiting for my ticket, but I am definitely in.'],
  [3, 8, 6, '08:00', '안녕하세요! 같이 가게 되어서 기뻐요.'],
  [3, 9, 6, '09:12', '저도요! マニラで会いましょう。'],
  [4, 10, 7, '16:00', 'Hi all. I like to arrive a day early so nobody has to run.'],
  [4, 12, 6, '22:40', 'Same. I will find us somewhere quiet for dinner before the show.'],
  [4, 14, 5, '18:25', 'Lovely. No onions for me, please.'],
  [6, 21, 5, '18:00', 'Doors are earlier than the start time on the ticket, so let us meet before that.'],
  [6, 23, 5, '18:32', 'My train gets in early in the afternoon. Perfect.'],
  [6, 24, 4, '20:10', 'I will be on the balcony, but I am joining you for food first.'],
  [7, 26, 4, '11:00', 'グッズ売り場に寄ってから入りませんか?'],
  [7, 27, 4, '13:20', 'Yes! I need a shirt.'],
  [10, 31, 6, '10:00', '다들 응원봉 있어요?'],
  [10, 32, 6, '10:08', '네! 배터리도 넉넉하게 가져갈게요.'],
  [10, 35, 5, '01:30', '저는 시카고에서 가요. Please be patient with my Korean!'],
  [11, 36, 5, '21:00', 'Oi, gente! Vamos chegar juntos?'],
  [11, 37, 5, '21:15', 'Vamos! Chego do Rio na véspera.'],
  [12, 39, 3, '09:00', 'I just saw that the show is cancelled. I am so sorry, everyone.'],
  [12, 40, 3, '09:25', 'Gutted. Please check your ticket seller for refunds.'],
  [14, 44, 4, '07:00', 'The show has been postponed. Is the new date still fine for all of you?'],
  [14, 46, 4, '07:40', 'Works for me.'],
  [15, 48, 6, '15:00', 'I have a spare tent if anyone wants to camp.'],
  [15, 50, 6, '15:20', 'Yes! I will bring the stove.'],
  [15, 51, 5, '17:45', 'مرحبا! This will be my first festival.'],
  [16, 40, 6, '17:10', 'Balcony people, hello. Who is bringing the biscuits?'],
  [16, 14, 6, '17:40', 'I am. Two kinds, to be safe.'],
  [17, 34, 5, '10:30', 'Is this the first time in Tokyo for anyone else?'],
  [17, 16, 5, '10:55', 'For me! I made a list of places to eat.'],
  [18, 10, 5, '15:00', 'I found a good coffee place near the yard. Shall we start there?'],
  [19, 17, 4, '19:20', 'The last train back is early, so plan to stay until morning.'],
  [19, 23, 4, '19:45', 'Perfect. I will sleep on the train home.'],
  [21, 19, 4, '23:00', '¡Hola! ¿Quién baila?'],
  [23, 2, 3, '08:15', 'I will be in the queue early. Coffee is on me.'],
  [24, 26, 3, '12:05', 'I know a calm noodle place for afterwards.'],
  [25, 61, 4, '13:00', 'Hi! Let us queue early so we get the front row.', { pinned: true, reactions: [[62, '👍']] }],
  [25, 62, 4, '13:20', 'I am in. I will bring water and snacks.'],
  [25, 63, 3, '13:05', 'My flight from Cebu lands in the morning, so I can make it.'],
  [26, 64, 3, '14:00', 'No rush for us. Dinner first, then our seats?'],
  [26, 65, 3, '14:25', 'Perfect. I like to sit and listen.'],
  [26, 66, 2, '13:30', 'Count me in. Upstairs has a nice view.'],
];

/** Set by the group's organizer, some minutes before the show starts. */
export const MEETING_POINTS: readonly (readonly [group: number, minutesBefore: number, place: string, note: string, pinned?: true])[] = [
  [2, 120, 'Main entrance, beside the ticket windows', 'Look for the yellow umbrella.', true],
  [6, 150, 'The benches opposite the front doors', 'We eat first, then queue together.'],
  [25, 180, 'Main entrance, left side', 'Ana has a pink cap.', true],
  [26, 90, 'The café across from the hall', 'We eat first, then go in together.'],
  [10, 180, '정문 앞 매표소', '늦으면 채팅에 남겨 주세요.'],
  [15, 60, 'Festival gate B, under the clock', 'First day only. We pick a new spot inside.', true],
];

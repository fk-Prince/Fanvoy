export const matches = {
  title: 'Find a group',
  concertLine: '{{city}}, {{date}}',
  order: 'Best fit for your plan first.',

  row: {
    spots_zero: 'No open spots right now',
    spots_one: '{{count}} open spot',
    spots_other: '{{count}} open spots',
    members: 'In the group: {{names}}',
    hint: 'Opens the group',
  },

  /** One sentence for each kind of MatchReason. */
  reasons: {
    sameCity: 'Also travelling from {{city}}',
    sameCountry: 'Starting from the same country: {{country}}',
    sameCountryUnnamed: 'Starting from the same country as you',
    similarBudget: 'Your budgets are close',
    sameSection: 'Same part of the venue: {{section}}',
    sharedArtists_one: 'You like the same artist: {{names}}',
    sharedArtists_other: 'You like the same artists: {{names}}',
    sharedGenres: 'You like the same music: {{genres}}',
    style: {
      front: 'Many of you want to be near the front',
      crowd: 'Many of you like being in the crowd',
      seated: 'Many of you prefer to sit and relax',
      back: 'Many of you like it at the back',
    },
    sharedLanguage: 'You share a language: {{language}}',
    sharedLanguageUnnamed: 'You share a language',
    none: 'We don’t know of much you have in common yet.',
  },

  ask: {
    action: 'Ask to join',
    hint: 'Asks to join {{group}}',
    waiting: 'Asked. Waiting for {{organizer}}.',
    cancel: 'Cancel request',
    cancelHint: 'Cancels your request to join {{group}}',
    waitlisted: 'You’re on the waiting list.',
    declinedBefore: 'This group declined your request.',
    askedTitle: 'Waiting for an answer',
  },

  sheet: {
    title: 'Ask to join {{group}}',
    body: '{{organizer}} decides who joins. You can ask up to {{count}} groups at a time.',
    note: 'Note to {{organizer}}',
    noteHint: 'Optional, up to {{count}} characters. For example, what you’re looking forward to.',
    send: 'Send request',
  },

  declined: {
    title: 'Your request was declined',
    body: '{{organizer}} declined your request to join {{group}}. You can ask another group or start your own.',
  },

  accepted: {
    title: 'You’re in',
    body: '{{organizer}} said yes. You’re going to {{concert}} with {{people}}.',
    bodySmall: '{{organizer}} said yes. You’re going to {{concert}} together.',
    hello: 'Say hello',
    group: 'See the group',
  },

  notClose: {
    title: 'Not a close match',
    detail: 'You can still ask. These groups have less in common with your plan.',
  },
  noClose: {
    title: 'No close match yet',
    body: 'Start a group and let others find you, or loosen something in your plan, such as the age range.',
  },
  empty: {
    title: 'No groups to suggest yet',
    body: 'Start the first one and let others find you. You can also loosen something in your plan, such as the age range.',
  },
  changePlan: 'Change my plan',
  start: 'Start a group',

  already: {
    title: 'You’re in {{group}}',
    body: 'You can be in one group for each concert. To join a different one, leave this group first.',
    unnamedTitle: 'You already have a group',
    open: 'Open the group',
    trips: 'Open my trips',
  },

  /** What is missing before groups can be shown. */
  needs: {
    planTitle: 'Add your plan first',
    planBody: 'Groups are suggested from your dates, where you travel from and what you need.',
    planAction: 'Make my plan',
    signInTitle: 'Log in to find a group',
    signInBody: 'You need an account before you can ask to join a group or start one.',
    signInAction: 'Log in',
    profileTitle: 'Finish your profile first',
    profileBody: 'Groups see your name and city when you ask to join.',
    profileAction: 'Finish my profile',
    closedTitle: 'Groups are closed for this concert',
    closedAction: 'Back to the concert',
  },

  form: {
    newTitle: 'Start a group',
    editTitle: 'Edit group',
    defaultName: '{{city}} group',
    name: 'Group name',
    nameHint: 'Anyone looking for a group can see it.',
    nameMissing: 'Give the group a name.',
    nameLink: 'Leave out web addresses and @names. Anyone can read this name.',
    nameRefused: 'This name can’t be used. Try a simpler one, without links or special characters.',
    maximum: 'Maximum group size',
    maximumHint: 'This includes you. You can change it later.',
    maximumLimit_one: 'There is {{count}} member now.',
    maximumLimit_other: 'There are {{count}} members now, so it can’t go below {{count}}.',
    people_one: '{{count}} person',
    people_other: '{{count}} people',
    create: 'Start the group',
    save: 'Save changes',
    cancelsRequests_one: 'Starting a group cancels your open request for this concert.',
    cancelsRequests_other: 'Starting a group cancels your {{count}} open requests for this concert.',
    organizerOnlyTitle: 'Only the organizer can edit this group',
    organizerOnlyBody: 'If something should change, ask {{organizer}}.',
    backToGroup: 'Back to the group',
  },
} as const;

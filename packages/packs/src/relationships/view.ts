import type { SignalContextRule, SignalRule, ViewConfig } from "@core/domain";

// Signal rules (product decision 2026-12-07, spec 01): the app only knows what the user told their
// assistant, so contact age is neutral context worded as such ("Last noted …"), never a nudge.
// Birthdays are context too. What earns attention are the user's own open loops: things they said
// they would do (2026-12-09: worded as the person's own note, not a "Follow up:" task).

const followUps = {
  field: "data.follow_ups",
  label_key: "what",
  date_key: "due",
  done_key: "done",
  icon: "list-todo",
} as const;

/** An open follow-up whose due date has passed: waiting on the user, so amber. */
const followUpOverdue: SignalRule = {
  when: "open_item",
  ...followUps,
  due: "overdue",
  label: "{value} · was due {relative}",
  tone: "warn",
};

/** The soonest open follow-up with a due date (today or later). */
const followUpDated: SignalRule = {
  when: "open_item",
  ...followUps,
  due: "upcoming",
  label: "{value} · due {day}",
};

/** Due within a week: the detail strip and Home. */
const followUpSoon: SignalRule = { ...followUpDated, within_days: 7 };

const followUpUndated: SignalRule = {
  when: "open_item",
  ...followUps,
  due: "undated",
  label: "{value}",
};

/** Gift ideas not bought yet, as context after a near birthday: "Birthday Friday · 1 gift idea". */
const giftContext: SignalContextRule = {
  when: "count_at_least",
  field: "data.gift_ideas",
  min: 1,
  where: { key: "purchased", equals: false },
  label: "{count} gift ideas",
  label_one: "1 gift idea",
};

/** A birthday in the next two weeks, with gift ideas if there are any. Neutral: context, not a reminder. */
const birthdaySoon: SignalRule = {
  when: "upcoming",
  field: "data.birthday",
  within_days: 14,
  annual: true,
  label: "Birthday {day}",
  icon: "cake",
  context: [giftContext],
};

const giftsToBuy: SignalRule = {
  when: "count_at_least",
  field: "data.gift_ideas",
  min: 1,
  where: { key: "purchased", equals: false },
  label: "{count} gift ideas to buy",
  label_one: "1 gift idea to buy",
  icon: "gift",
};

/** The later of `last_contact_date` and the newest touchpoint: computed when read, never stored. */
const contactSources = [{ field: "data.last_contact_date" }, { field: "data.touchpoints", key: "date" }];

const lastNoted: SignalRule = {
  when: "latest_date",
  sources: contactSources,
  label: "Last noted {relative}",
  icon: "message-circle",
};

export const relationshipsView: ViewConfig = {
  collection: {
    default_layout: "cards",
    cards: {
      type: "card",
      header: {
        title: "data.name",
        subtitle: { fields: ["data.role", "data.company"], separator: " at " },
        left: [{ type: "avatar", field: "data.name", tint_field: "data.relationship_type" }],
      },
      body: [
        {
          type: "facts",
          items: [
            { label: "Relationship", field: "data.relationship_type", icon: "user" },
            { label: "Location", field: "data.location", icon: "map-pin" },
          ],
        },
        {
          type: "signal",
          // One line: the most urgent open follow-up, else a birthday soon, else the last contact on
          // record. A person with none of these has no line (no invented "catch up" nudge).
          rules: [followUpOverdue, followUpDated, followUpUndated, birthdaySoon, lastNoted],
        },
      ],
    },
    table: {
      columns: [
        { field: "data.name", label: "Name", sortable: true },
        { field: "data.company", label: "Company", sortable: true },
        { field: "data.relationship_type", label: "Relationship", renderer: "badge" },
        { field: "data.location", label: "Location" },
      ],
    },
    sort: { field: "updated_at", dir: "desc" },
    // People with open promises first (overdue, then soonest due, then undated), then everyone
    // A–Z with letter dividers.
    sections: {
      groups: [
        { title: "Things you said you'd do", rules: [followUpOverdue, followUpDated, followUpUndated] },
      ],
      rest: { title: "Everyone", letters: true },
    },
    // Home's "Worth a look": follow-ups overdue or due within a week, and birthdays in the next two.
    highlights: { rules: [followUpOverdue, followUpSoon, birthdaySoon] },
  },
  detail: {
    header: {
      title: "data.name",
      subtitle: { fields: ["data.role", "data.company"], separator: " at " },
      badges: ["data.relationship_type"],
    },
    // What matters now, one line per fact: a follow-up overdue or due this week, the birthday (with
    // gift ideas when it is near), the last contact on record, gifts to buy.
    strip: [
      {
        type: "signals",
        rules: [
          followUpOverdue,
          followUpSoon,
          birthdaySoon,
          {
            when: "upcoming",
            field: "data.birthday",
            within_days: 366,
            annual: true,
            label: "Birthday {relative}",
            icon: "cake",
          },
          { ...lastNoted, label: "Last noted {relative}, as far as Kibako knows" },
          giftsToBuy,
        ],
      },
    ],
    layout: "two_column",
    main: [
      {
        type: "checklist",
        title: "Things you said you'd do",
        field: "data.follow_ups",
        label_key: "what",
        checked_key: "done",
        due_key: "due",
      },
      {
        type: "timeline",
        title: "Conversations",
        field: "data.touchpoints",
        date_key: "date",
        title_key: "summary",
        body_key: "channel",
        icons: {
          in_person: "users",
          call: "phone",
          video: "video",
          message: "message-circle",
          email: "mail",
          event: "calendar",
        },
        empty: "Nothing noted yet.",
      },
    ],
    sidebar_title: "Things to remember",
    sidebar: [
      // Quiet ways to reach them: only what the user shared (spec 01, contact details 2026-12-07).
      {
        type: "links",
        title: "Ways to reach them",
        items: [
          { field: "data.emails", kind: "email" },
          { field: "data.phone", kind: "phone" },
          { field: "data.links", kind: "url", label_key: "label", url_key: "url" },
        ],
      },
      {
        type: "key_value",
        fields: [
          { field: "data.met_at", label: "How you met" },
          { field: "data.birthday", label: "Birthday", renderer: "date" },
          { field: "data.location", label: "Lives in" },
        ],
      },
      { type: "tag_list", title: "Interests", field: "data.interests" },
      { type: "tag_list", title: "Dietary needs", field: "data.dietary_restrictions" },
      {
        type: "checklist",
        title: "Gift ideas",
        field: "data.gift_ideas",
        label_key: "idea",
        checked_key: "purchased",
      },
      { type: "markdown", title: "Notes", field: "data.notes", style: "note" },
    ],
  },
  // ---- Record forms (forms redesign, 2026-12-07; spec 01 "form layout") ----
  // The "New" sheet shows the essential sections (who they are, promises, notes); the rest are
  // named disclosures there. In the edit form "How to reach them" folds while it is empty.
  form: {
    noun: "person",
    sections: [
      {
        title: "Who they are",
        fields: ["data.name", "data.relationship_type", "data.role", "data.company", "data.location"],
        essential: true,
      },
      { title: "How to reach them", fields: ["data.emails", "data.phone", "data.links"], collapsed: true },
      { title: "How you know them", fields: ["data.met_at", "data.birthday"] },
      { title: "Promises", fields: ["data.follow_ups"], essential: true },
      {
        title: "What matters to them",
        fields: ["data.interests", "data.dietary_restrictions", "data.gift_ideas"],
      },
      { title: "Conversations", fields: ["data.touchpoints", "data.last_contact_date"] },
      { title: "Notes", fields: ["data.notes"], essential: true },
    ],
  },
};

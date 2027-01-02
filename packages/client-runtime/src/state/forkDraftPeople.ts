// fork: comma-drafts. How a message draft names people, the same on every client.

/** One person, who has initials. A channel, a group and a phone number have none. */
export const isPerson = (name: string) => /^\p{L}/u.test(name) && !name.includes(",");

/** A person's first name. An address, a number or a group stays whole. */
export const firstName = (name: string) =>
  /[,@\d]/.test(name) ? name : (name.trim().split(/\s+/)[0] ?? name);

/** A person by first name, or a channel. A group, number or address stays out of the button. */
export function shortRecipient(name: string) {
  if (/^#[\w-]{1,24}$/.test(name)) return name;
  if (name.includes(",")) return null;
  const first = firstName(name);
  return /^\p{L}[\p{L}'’.-]{0,19}$/u.test(first) ? first : null;
}

/** The initials in a person's circle, and which of `tones` colors it has. */
export function personFace(name: string, tones: number) {
  const words = name.trim().split(/\s+/);
  const [first = ""] = words;
  const last = words.length > 1 ? (words.at(-1) ?? "") : "";
  return {
    initials: `${Array.from(first)[0] ?? ""}${Array.from(last)[0] ?? ""}`,
    tone: first.length % tones,
  };
}

interface Addressed {
  readonly platform: string;
  readonly recipientName: string;
  readonly recipientAddress: string;
  readonly recipients?:
    | readonly { readonly name?: string | undefined; readonly address: string }[]
    | undefined;
}

/** What still fits on a button. */
const LONGEST_GROUP = 40;

/** Who a draft goes to. A group has more than one address, whatever it is called. */
export function draftRecipient(draft: Addressed) {
  const { platform, recipientName: name, recipientAddress } = draft;
  const members =
    draft.recipients ??
    recipientAddress
      .split(",")
      .map((address) => ({ name: undefined, address: address.trim() }))
      .filter(({ address }) => address !== "");
  // An email's line also has those in copy, and its card lists them in fields of their own.
  const isGroup = platform !== "gmail" && members.length > 1;
  return {
    isGroup,
    isPerson: !isGroup && isPerson(name),
    /** Everybody by name and address, or only the address where nothing says the name. */
    line: isGroup
      ? members
          .map((member) =>
            member.name && member.name !== member.address
              ? `${member.name} ${member.address}`
              : member.address,
          )
          .join(", ")
      : recipientAddress === name
        ? ""
        : recipientAddress,
    /** For the button. Null where it would not fit or is only numbers. */
    short: isGroup
      ? /\p{L}/u.test(name) && name.length <= LONGEST_GROUP
        ? name
        : null
      : shortRecipient(name),
  };
}

// What the illustrations in the guide to the C book show.

export const NOTES_K = {
  kbits: "The field from position 6, three bits long. Shifting brings it to the right end, the mask removes what stands to its left. The lowest bit of the field has the position 6 + 1 minus 3.",
  kstack: "The state of the stack after each word. An operator takes two numbers and leaves one, so at the end exactly one is left: the result.",
  kungetch: "Where a number ends one sees only at the character behind it. This character belongs to somebody else, so it goes back.",
  kqsort: "After one step the chosen element is at its final place: everything smaller is on its left, everything else on its right. Both sides are sorted in the same way.",
  karrays: "Above, an array of addresses that lead to texts of any length. Below, a rectangle of letters without a single address. That is why neither can be passed where the other is expected.",
  kdecl: "The numbers show the order of reading. From the name to the right, at a bracket back to the left, then out of the bracket, and the same again.",
  ktree: "For each node, all words on its left are smaller and all on its right are larger. At every step of a search one of the two sides falls away.",
  khash: "The hash function turns a word into the number of a place. Three words have got the place 0 and stand in one list there.",
  kfile: "Most calls of getc only move the pointer in the buffer. The kernel is asked only when the buffer is used up.",
  kfree: "In front of each block there is a header with its size. The free blocks form a ring in the order of their addresses. If a block becomes free between two free ones, the three are joined.",
};

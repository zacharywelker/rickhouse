/** What a closed filter button has picked, read out after its name: the button's aria-label replaces the visible badge or suffix. */
export function PickedDescription({ id, picked }: { id: string; picked: readonly string[] }) {
  return picked.length > 0 ? <span id={id} className="sr-only">{`Selected: ${picked.join(", ")}`}</span> : null;
}

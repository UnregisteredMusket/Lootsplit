import { Pin } from "lucide-react";
import { toast } from "sonner";
import { compassScreens, pinToDial } from "@/lib/quire/compass";
import { useSeat } from "@/lib/quire/seat";
import { usePrefs } from "@/lib/quire/prefs";
import { useDial } from "./use-dial";
import "@/components/control-panel/pins.css";

/**
 * Feature screen header on the compass layout: pin this screen to the dial.
 *
 * The header's button used to pin to the Desk, but the compass layout does not show the Desk's
 * Pinned row, so the pin was saved and never seen (access audit A4, owner 2026-12-17). Here it
 * saves to the dial, the six shortcuts the compass does show, with the wording and the store the
 * compass's own "Pin to dial" already uses. The classic layout keeps Pin to Desk.
 */
export function PinToDial({ feature }: { feature: string }) {
  const { prefs } = usePrefs();
  const dm = useSeat().role === "dm";
  const dial = useDial(dm);
  const target = compassScreens(dm).find((s) => s.href === `/features/${feature}`);
  // With the dial turned off in settings there is nothing to pin to.
  if (!target || !prefs.compassDial) return null;
  const pinned = dial.ids.includes(target.id);
  return (
    <button
      type="button"
      className="pin-to-desk"
      aria-pressed={pinned}
      disabled={pinned}
      onClick={() => {
        dial.save(pinToDial(dial.ids, target.id, dm));
        toast.success(`${target.title} pinned to your dial.`);
      }}
    >
      <Pin size={16} aria-hidden="true" />
      {pinned ? "On your dial" : "Pin to dial"}
    </button>
  );
}

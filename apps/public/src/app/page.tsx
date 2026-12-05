import Link from "next/link";
import { Heart, ArrowRight, Footprints } from "lucide-react";
import { Belly } from "@movement/ui/belly";
import { BabyRotation } from "@movement/ui/icons";

export default function Home() {
  return <div className="public-entry mobile-welcome">
    <a className="skip-link" href="#public-main">Skip to content</a>
    <header className="public-header wrap"><Link href="/" className="public-brand"><Heart size={23} strokeWidth={1.6} aria-hidden="true" /><span>Movement tracker</span></Link><Link href="/login" prefetch={false} className="public-text-link">Sign in</Link></header>
    <main id="public-main">
      <section className="public-hero wrap" aria-labelledby="public-heading" data-enter>
        <div className="public-intro">
          <h1 id="public-heading">Track your baby’s movements</h1>
          <p>Record where you feel each movement.</p>
        </div>
        <div className="public-preview app-frame" aria-label="Belly illustration">
          <Belly summary />
        </div>
        <div className="onboarding-gestures" aria-label="How to record movements">
          <span><Footprints className="kick-ink" size={24} strokeWidth={1.7} aria-hidden="true" />Tap for a kick</span>
          <span><BabyRotation className="rotation-ink" size={27} strokeWidth={1.65} aria-hidden="true" />Hold for a rotation</span>
        </div>
        <div className="onboarding-actions">
          <Link href="/demo" prefetch={false} className="primary-button public-cta">Try demo<ArrowRight size={20} aria-hidden="true" /></Link>
          <p className="public-storage-note">No account needed</p>
        </div>
      </section>
    </main>
  </div>;
}

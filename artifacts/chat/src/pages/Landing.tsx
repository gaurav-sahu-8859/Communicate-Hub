import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { MessageCircle, Zap, ShieldCheck, Users } from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Landing() {
  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-emerald-50 via-white to-emerald-50 text-foreground">
      <header className="flex items-center justify-between px-6 py-5 max-w-6xl mx-auto">
        <div className="flex items-center gap-2">
          <img src={`${basePath}/logo.svg`} alt="Logo" className="h-9 w-9" />
          <span className="text-lg font-semibold tracking-tight">PulseChat</span>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost">
            <Link href="/sign-in">Sign in</Link>
          </Button>
          <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
            <Link href="/sign-up">Get started</Link>
          </Button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-16 grid md:grid-cols-2 gap-12 items-center">
        <div>
          <h1 className="text-5xl font-bold tracking-tight leading-tight">
            Real-time conversations,
            <span className="text-emerald-600"> beautifully simple.</span>
          </h1>
          <p className="mt-5 text-lg text-muted-foreground">
            PulseChat is a lightning-fast 1:1 messaging app with live presence,
            typing indicators, and instant delivery. Sign up and start chatting
            in seconds.
          </p>
          <div className="mt-8 flex gap-3">
            <Button
              asChild
              size="lg"
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              <Link href="/sign-up">Create your account</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/sign-in">I already have one</Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <FeatureCard
            icon={<MessageCircle className="h-5 w-5" />}
            title="1:1 chat"
            text="Direct messages with anyone you can find."
          />
          <FeatureCard
            icon={<Zap className="h-5 w-5" />}
            title="Real-time"
            text="Messages arrive instantly via WebSockets."
          />
          <FeatureCard
            icon={<Users className="h-5 w-5" />}
            title="Presence"
            text="See who is online right now."
          />
          <FeatureCard
            icon={<ShieldCheck className="h-5 w-5" />}
            title="Secure"
            text="Authentication powered by Clerk."
          />
        </div>
      </main>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="bg-white border rounded-2xl p-5 shadow-sm">
      <div className="h-9 w-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center mb-3">
        {icon}
      </div>
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm text-muted-foreground mt-1">{text}</p>
    </div>
  );
}

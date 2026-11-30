import { SignUpView } from "@/components/SignUpView";
import { zoomableViewport } from "@/lib/zoomable-viewport";

// A page cannot export `viewport` from a client component, which is why the
// form lives in SignUpView.
export const viewport = zoomableViewport;

export default function SignUpPage() {
  return <SignUpView />;
}

import { SignInView } from "@/components/SignInView";
import { zoomableViewport } from "@/lib/zoomable-viewport";

export const viewport = zoomableViewport;

export default function SignInPage() {
  return <SignInView />;
}

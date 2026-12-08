// The production icon, as GitHub shows the Bottega app, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/bottega-web-apple-touch-180.png";

export function T3AppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}

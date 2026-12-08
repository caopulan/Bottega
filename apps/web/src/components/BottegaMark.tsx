import type { ComponentProps } from "react";
import terminal from "../../../../assets/prod/app-icon.icon/Assets/terminal.svg";

export function BottegaMark(props: ComponentProps<"img">) {
  return <img src={terminal} width={24} height={24} alt="" {...props} />;
}

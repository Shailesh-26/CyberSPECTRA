import { Banknote, CircleDashed, Factory, Landmark, RadioTower, TrainFront, User, Users, UsersRound, Building2, Zap } from "lucide-react";

import type { SelectOption } from "../components/ui";
import { SECTORS, SIZE_BANDS } from "./roles";

const SECTOR_EXTRA: Record<string, Pick<SelectOption, "icon" | "description">> = {
  banking_finance_insurance: { icon: Banknote, description: "Banks, NBFCs, insurers and payment systems" },
  power_energy: { icon: Zap, description: "Generation, transmission, distribution, oil and gas" },
  telecom: { icon: RadioTower, description: "Telecom operators and internet service providers" },
  transport: { icon: TrainFront, description: "Rail, metro, aviation, ports and shipping" },
  government: { icon: Landmark, description: "Ministries, departments and e-governance services" },
  strategic_public_enterprises: { icon: Factory, description: "Strategic sectors and public sector undertakings" },
  other: { icon: CircleDashed, description: "Any other critical information infrastructure" },
};

const SIZE_EXTRA: Record<string, Pick<SelectOption, "icon" | "description">> = {
  small: { icon: User, description: "Usually a small or outsourced SOC" },
  medium: { icon: Users, description: "A few analysts per shift" },
  large: { icon: UsersRound, description: "Tiered SOC, several teams" },
  very_large: { icon: Building2, description: "Multi-site or group-wide SOC" },
};

export const SECTOR_OPTIONS: SelectOption[] = SECTORS.map((s) => ({ ...s, ...SECTOR_EXTRA[s.value] }));
export const SIZE_OPTIONS: SelectOption[] = SIZE_BANDS.map((s) => ({ ...s, ...SIZE_EXTRA[s.value] }));

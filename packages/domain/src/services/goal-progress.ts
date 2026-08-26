import { Money } from "../value-objects/money";
import { Percentage } from "../value-objects/percentage";

export type GoalProgress = {
  achieved: Money;
  target: Money;
  percentage: Percentage;
  /** Nunca negativo: meta batida mostra zero, não "falta -R$ 300". */
  remaining: Money;
  reached: boolean;
};

export function calculateGoalProgress(achieved: Money, target: Money): GoalProgress {
  // Meta não positiva é meta não definida. Reportar "batida" com 0% seria
  // contraditório na tela; a UI usa `reached: false` para não renderizar o widget.
  if (target.cents <= 0) {
    return {
      achieved,
      target,
      percentage: Percentage.of(0),
      remaining: Money.zero(target.currency),
      reached: false,
    };
  }

  const percentage = Percentage.ratio(achieved.cents, target.cents);
  const missing = target.minus(achieved);

  return {
    achieved,
    target,
    percentage,
    remaining: missing.cents > 0 ? missing : Money.zero(target.currency),
    reached: achieved.compareTo(target) >= 0,
  };
}

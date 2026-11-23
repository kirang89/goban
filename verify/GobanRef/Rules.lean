import GobanRef
import GobanRef.Score
import GobanRef.Seki

/-!
# Area and territory counts relate exactly

For the same position and statuses, counted once under area rules (komi `ka`, in half points)
and once under territory rules (komi `kt`):

* `area_minus_territory`: the area margin minus the territory margin is exactly twice the
  difference in living stones (Black minus White), minus twice the difference in prisoners,
  minus the difference in komi, minus twice the handicap compensation (area rules only), plus
  twice the territory that seki takes away under territory rules (Black's minus White's).
* `area_minus_territory_no_seki`: with no seki, that last term is zero, so the margins differ by
  exactly the stones, the prisoners, the komi and the handicap.
* `seki_territory_le_area`: the territory seki takes away is never negative.
* `living_stones_same`: both counts see the same living stones.

Margins are in half points, as `score` gives them.
-/

namespace GobanRef.Rules

open GobanRef Score Seki

/-- The same settings counted under area rules, with komi `k` (in half points). -/
def asArea (s : Settings) (k : Int) : Settings := { s with rules := .area, komi2 := k }
/-- The same settings counted under territory rules, with komi `k` (in half points). -/
def asTerritory (s : Settings) (k : Int) : Settings := { s with rules := .territory, komi2 := k }

theorem tally_stonesBlack (f : Point → Kind) : ∀ (l : List Point) (c : Count),
    (tally f l c).stonesBlack = c.stonesBlack + l.countP (fun p => f p == .stone .black)
  | [], c => by simp [tally]
  | p :: rest, c => by
    rw [tally, tally_stonesBlack f rest, List.countP_cons]
    cases h : f p with
    | stone col => cases col <;> simp [Count.add, h] <;> omega
    | territory col => cases col <;> simp [Count.add, h]
    | neutral => simp [Count.add, h]

theorem tally_stonesWhite (f : Point → Kind) : ∀ (l : List Point) (c : Count),
    (tally f l c).stonesWhite = c.stonesWhite + l.countP (fun p => f p == .stone .white)
  | [], c => by simp [tally]
  | p :: rest, c => by
    rw [tally, tally_stonesWhite f rest, List.countP_cons]
    cases h : f p with
    | stone col => cases col <;> simp [Count.add, h] <;> omega
    | territory col => cases col <;> simp [Count.add, h]
    | neutral => simp [Count.add, h]

/-- Whether a point is a stone doesn't depend on which regions count for nobody. -/
theorem kindAt_stone {size : Nat} {cells : Array (Option Color)} (N N' : List Point → Bool) (p : Point) (c : Color) :
    (kindAt size cells N p == .stone c) = (kindAt size cells N' p == .stone c) := by
  simp only [kindAt]
  cases cell cells (index size p) with
  | some d => rfl
  | none =>
    cases owner size cells N p <;> cases owner size cells N' p <;> rfl

/-- Both counts see the same living stones. -/
theorem living_stones_same (size : Nat) (cells : Array (Option Color)) (s : Settings) (ka kt : Int) :
    (score size cells (asTerritory s kt)).count.stonesBlack = (score size cells (asArea s ka)).count.stonesBlack ∧
    (score size cells (asTerritory s kt)).count.stonesWhite = (score size cells (asArea s ka)).count.stonesWhite := by
  have hcells : aliveCells size cells (asTerritory s kt) = aliveCells size cells (asArea s ka) := rfl
  simp only [score, asTerritory, asArea, count, tally_stonesBlack, tally_stonesWhite]
  rw [show aliveCells size cells { s with rules := .territory, komi2 := kt } = aliveCells size cells { s with rules := .area, komi2 := ka } from hcells]
  constructor <;> (congr 1; apply List.countP_congr; intro p _; rw [kindAt_stone _ (neutralRegion size cells { s with rules := .area, komi2 := ka })])

/-- The territory seki takes away under territory rules is never negative. -/
theorem seki_territory_le_area (size : Nat) (cells : Array (Option Color)) (s : Settings) (ka kt : Int) :
    (score size cells (asTerritory s kt)).count.territoryBlack ≤ (score size cells (asArea s ka)).count.territoryBlack ∧
    (score size cells (asTerritory s kt)).count.territoryWhite ≤ (score size cells (asArea s ka)).count.territoryWhite := by
  have hcells : aliveCells size cells (asTerritory s kt) = aliveCells size cells (asArea s ka) := rfl
  have harea : neutralRegion size cells (asArea s ka) = fun _ => false := by
    funext r; simp [neutralRegion, asArea]
  have := count_territory_mono (size := size) (cells := aliveCells size cells (asArea s ka))
    (N := neutralRegion size cells (asArea s ka)) (N' := neutralRegion size cells (asTerritory s kt))
    (by intro r h; rw [harea] at h; cases h)
  simp only [score, asTerritory, asArea] at this ⊢
  rw [show aliveCells size cells { s with rules := .territory, komi2 := kt } = aliveCells size cells { s with rules := .area, komi2 := ka } from hcells]
  exact this

/--
The area margin minus the territory margin, exactly: living stones, prisoners, komi, handicap,
and the territory seki takes away under territory rules.
-/
theorem area_minus_territory (size : Nat) (cells : Array (Option Color)) (s : Settings) (ka kt : Int) :
    let a := score size cells (asArea s ka)
    let t := score size cells (asTerritory s kt)
    (a.black2 - a.white2) - (t.black2 - t.white2) =
      2 * ((a.count.stonesBlack : Int) - a.count.stonesWhite)
      - 2 * ((prisoners size cells s .black : Int) - prisoners size cells s .white)
      - (ka - kt)
      - 2 * (s.handicap : Int)
      + 2 * (((a.count.territoryBlack : Int) - t.count.territoryBlack)
          - ((a.count.territoryWhite : Int) - t.count.territoryWhite)) := by
  have hp : ∀ c, prisoners size cells (asTerritory s kt) c = prisoners size cells s c := fun _ => rfl
  simp only [score, asArea, asTerritory] at hp ⊢
  simp only [hp]
  push_cast
  omega

/--
With no seki, the area margin minus the territory margin is exactly twice the difference in
living stones, minus twice the difference in prisoners, minus the difference in komi, minus
twice the handicap compensation.
-/
theorem area_minus_territory_no_seki (size : Nat) (cells : Array (Option Color)) (s : Settings) (ka kt : Int)
    (h : ∀ p, s.status p ≠ .seki) :
    let a := score size cells (asArea s ka)
    let t := score size cells (asTerritory s kt)
    (a.black2 - a.white2) - (t.black2 - t.white2) =
      2 * ((a.count.stonesBlack : Int) - a.count.stonesWhite)
      - 2 * ((prisoners size cells s .black : Int) - prisoners size cells s .white)
      - (ka - kt)
      - 2 * (s.handicap : Int) := by
  -- With no seki, no region counts for nobody under either rules, so the counts are the same.
  have hsame : (score size cells (asTerritory s kt)).count = (score size cells (asArea s ka)).count := by
    have harea : neutralRegion size cells (asArea s ka) = fun _ => false := by
      funext r; simp [neutralRegion, asArea]
    have hterr : neutralRegion size cells (asTerritory s kt) = fun _ => false := by
      funext region
      simp only [neutralRegion, asTerritory, touchesSeki, territory_beq_territory, Bool.true_and]
      rw [List.any_eq_false]
      intro q _
      simp only [List.any_eq_true, Bool.and_eq_true, beq_iff_eq, not_exists, not_and]
      intro r _ _
      exact h r
    have hcells : aliveCells size cells (asTerritory s kt) = aliveCells size cells (asArea s ka) := rfl
    simp only [score, asTerritory, asArea] at harea hterr hcells ⊢
    rw [hterr, harea, hcells]
  have := area_minus_territory size cells s ka kt
  simp only at this ⊢
  rw [hsame] at this
  omega

end GobanRef.Rules

import GobanRef
import GobanRef.Score

/-- Acceptance fixture: a pass advances the turn and move number. -/
example : (GobanRef.apply (GobanRef.initial 5) .pass) =
    .accepted { (GobanRef.initial 5) with
      next := .white
      lastMove := some { kind := true, point := none, color := .black }
      moveNumber := 1
      previous := none } := by
  rfl

example :
    match GobanRef.apply (GobanRef.initial 5) (.play { x := 5, y := 0 }) with
    | .rejected b .outOfBounds => b = GobanRef.initial 5
    | _ => False := by
  rfl

example :
    let b0 := GobanRef.initial 3
    let b1 := match GobanRef.apply b0 (.play { x := 1, y := 0 }) with | .accepted b => b | _ => b0
    let b2 := match GobanRef.apply b1 (.play { x := 0, y := 0 }) with | .accepted b => b | _ => b1
    match GobanRef.apply b2 (.play { x := 0, y := 1 }) with
    | .accepted b => b.capturesBlack = 1
    | _ => False := by
  rfl

/-! Scoring: a 3×3 board with one black stone in the middle. -/
namespace ScoreAcceptance
open GobanRef GobanRef.Score

def centre : Array (Option Color) := (Array.replicate 9 none).set! 4 (some .black)
def settings (rules : Rules) (komi2 : Int) : Settings :=
  { rules, komi2, capturesBlack := 0, capturesWhite := 0 }
def middle (status : Status) : Point → Status := fun p => if p = { x := 1, y := 1 } then status else .alive

/-- Area: the stone and the 8 empty points around it are Black's; White has only komi. -/
example : (score 3 centre (settings .area 15)).black2 = 18 ∧ (score 3 centre (settings .area 15)).white2 = 15 := by
  decide

/-- Territory: the 8 empty points, but not the stone. -/
example : (score 3 centre (settings .territory 13)).black2 = 16 := by
  decide

/-- Territory rules: a seki stone's region counts for nobody, and the stone isn't a prisoner. -/
example : (score 3 centre { settings .territory 0 with status := middle .seki }).black2 = 0 ∧
    (score 3 centre { settings .territory 0 with status := middle .seki }).white2 = 0 ∧
    (score 3 centre { settings .territory 0 with status := middle .seki }).count.neutral = 8 := by
  decide

/-- Area rules: seki changes nothing. -/
example : (score 3 centre { settings .area 15 with status := middle .seki }).black2 = 18 := by
  decide

/-- A dead black stone leaves an empty board: nobody's territory, and a prisoner for White. -/
example : (score 3 centre { settings .territory 0 with status := middle .dead }).white2 = 2 ∧
    (score 3 centre { settings .territory 0 with status := middle .dead }).count.neutral = 9 := by
  decide

end ScoreAcceptance

import Lean
import GobanRef
import GobanRef.Score

/-!
Scores the position at the end of a sequence of moves, for comparison with
`src/scoring.mjs` (see `test/reference.test.mjs`). Input on stdin:
`{"size":9,"moves":[{"x":4,"y":0},null,…],"rules":"territory"|"area","komi2":13,
"dead":[{"x":1,"y":1}],"neutral":[…],"handicap":2}`, where `handicap` is optional. `null` is a pass; refused moves are skipped,
as in `Main.lean`.
-/

open Lean GobanRef GobanRef.Score

structure InputPoint where
  x : Int
  y : Int
  deriving FromJson

structure Input where
  size : Nat
  moves : Array (Option InputPoint)
  rules : String
  komi2 : Int
  dead : Array InputPoint
  neutral : Array InputPoint
  handicap : Option Nat := none
  deriving FromJson

def toPoint (p : InputPoint) : Point := { x := p.x.toNat, y := p.y.toNat }

def replay (b : Board) : List (Option InputPoint) → Board
  | [] => b
  | move :: rest =>
    let result := match move with
      | none => apply b .pass
      | some p => if p.x < 0 || p.y < 0 then .rejected b .outOfBounds else apply b (.play (toPoint p))
    match result with
    | .accepted b' => replay b' rest
    | .rejected b' _ => replay b' rest

def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  match (Json.parse input >>= fromJson? : Except String Input) with
  | .error e => throw (IO.userError e)
  | .ok request =>
    let b := replay (initial request.size) request.moves.toList
    let settings : Settings := {
      rules := if request.rules == "area" then .area else .territory
      komi2 := request.komi2
      capturesBlack := b.capturesBlack
      capturesWhite := b.capturesWhite
      dead := request.dead.toList.map toPoint
      neutral := request.neutral.toList.map toPoint
      handicap := request.handicap.getD 0 }
    let r := score b.size b.cells settings
    IO.println ("{\"black2\":" ++ toString r.black2 ++ ",\"white2\":" ++ toString r.white2 ++
      ",\"stonesBlack\":" ++ toString r.count.stonesBlack ++ ",\"stonesWhite\":" ++ toString r.count.stonesWhite ++
      ",\"territoryBlack\":" ++ toString r.count.territoryBlack ++ ",\"territoryWhite\":" ++ toString r.count.territoryWhite ++
      ",\"neutral\":" ++ toString r.count.neutral ++ "}")

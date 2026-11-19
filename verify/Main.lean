import Lean
import GobanRef

open Lean GobanRef

structure InputPoint where
  x : Int
  y : Int
  deriving FromJson

structure Input where
  size : Nat
  moves : Array (Option InputPoint)
  deriving FromJson

def escColor : Color → String
  | .black => "black"
  | .white => "white"

def jsonPoint (p : Point) : String :=
  "{\"x\":" ++ toString p.x ++ ",\"y\":" ++ toString p.y ++ "}"

def jsonStones (b : Board) : String :=
  let points := (List.range (b.size * b.size)).filterMap fun i =>
    match cell b.cells i with
    | none => none
    | some c =>
      let x := i % b.size
      let y := i / b.size
      some ("{\"x\":" ++ toString x ++ ",\"y\":" ++ toString y ++ ",\"color\":\"" ++ escColor c ++ "\"}")
  "[" ++ String.intercalate "," points ++ "]"

def jsonLast : Option LastMove → String
  | none => "null"
  | some m =>
    if m.kind then "{\"kind\":\"pass\",\"color\":\"" ++ escColor m.color ++ "\"}"
    else match m.point with
      | some p => "{\"kind\":\"play\",\"point\":" ++ jsonPoint p ++ ",\"color\":\"" ++ escColor m.color ++ "\"}"
      | none => "null"

def jsonState (b : Board) : String :=
  "{\"size\":" ++ toString b.size ++
  ",\"stones\":" ++ jsonStones b ++
  ",\"next\":\"" ++ escColor b.next ++ "\"" ++
  ",\"captures\":{\"black\":" ++ toString b.capturesBlack ++ ",\"white\":" ++ toString b.capturesWhite ++ "}" ++
  ",\"lastMove\":" ++ jsonLast b.lastMove ++
  ",\"moveNumber\":" ++ toString b.moveNumber ++ "}"

def jsonError : Error → String
  | .outOfBounds => "out-of-bounds"
  | .occupied => "occupied"
  | .suicide => "suicide"
  | .ko => "ko"

def jsonResult : ApplyResult → String
  | .accepted b => "{\"state\":" ++ jsonState b ++ "}"
  | .rejected b e => "{\"state\":" ++ jsonState b ++ ",\"error\":\"" ++ jsonError e ++ "\"}"

def main : IO Unit := do
  let stdin ← IO.getStdin
  let input ← stdin.getLine
  match (Json.parse input >>= fromJson? : Except String Input) with
  | .error e => throw (IO.userError e)
  | .ok request =>
    let rec go (b : Board) (moves : List (Option InputPoint)) : List String :=
      match moves with
      | [] => []
      | move :: rest =>
        let result := match move with
          | none => apply b .pass
          | some p =>
            if p.x < 0 || p.y < 0 then .rejected b .outOfBounds
            else apply b (.play { x := p.x.toNat, y := p.y.toNat })
        let next := match result with
          | .accepted b' => b'
          | .rejected b' _ => b'
        jsonResult result :: go next rest
    IO.println ("[" ++ String.intercalate "," (go (initial request.size) request.moves.toList) ++ "]")

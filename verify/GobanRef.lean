import Std

namespace GobanRef

inductive Color where
  | black | white
  deriving DecidableEq, Repr

namespace Color
def other : Color → Color
  | .black => .white
  | .white => .black
end Color

structure Point where
  x : Nat
  y : Nat
  deriving DecidableEq, Repr

inductive Action where
  | play (point : Point)
  | pass
  deriving Repr

inductive Error where
  | outOfBounds | occupied | suicide | ko
  deriving Repr, DecidableEq

structure LastMove where
  kind : Bool -- true is pass, false is play
  point : Option Point
  color : Color

structure Board where
  size : Nat
  cells : Array (Option Color)
  next : Color
  capturesBlack : Nat
  capturesWhite : Nat
  lastMove : Option LastMove
  moveNumber : Nat
  previous : Option (Array (Option Color))

inductive ApplyResult where
  | accepted (board : Board)
  | rejected (board : Board) (error : Error)

def initial (size : Nat) : Board :=
  { size := size
    cells := Array.replicate (size * size) none
    next := .black
    capturesBlack := 0
    capturesWhite := 0
    lastMove := none
    moveNumber := 0
    previous := none }

def index (size : Nat) (p : Point) : Nat := p.y * size + p.x

def inBounds (b : Board) (p : Point) : Bool := p.x < b.size && p.y < b.size

def cell (cells : Array (Option Color)) (i : Nat) : Option Color := cells[i]?.join

def neighbours (size : Nat) (p : Point) : List Point :=
  (if p.x > 0 then [{ x := p.x - 1, y := p.y }] else []) ++
  (if p.x + 1 < size then [{ x := p.x + 1, y := p.y }] else []) ++
  (if p.y > 0 then [{ x := p.x, y := p.y - 1 }] else []) ++
  (if p.y + 1 < size then [{ x := p.x, y := p.y + 1 }] else [])

def samePoint (a b : Point) : Bool := a.x == b.x && a.y == b.y

def group (size : Nat) (cells : Array (Option Color)) (start : Point) : List Point :=
  let color := cell cells (index size start)
  let rec go (fuel : Nat) (todo seen : List Point) : List Point :=
    match fuel, todo with
    | 0, _ | _, [] => seen
    | fuel + 1, p :: rest =>
      if seen.any (samePoint p) || cell cells (index size p) != color then go fuel rest seen
      else go fuel (neighbours size p ++ rest) (p :: seen)
  if color.isNone then [] else
    -- The initial point and at most four queued neighbours per visited cell.
    go (1 + 4 * (size * size)) [start] []

def hasLiberty (size : Nat) (cells : Array (Option Color)) (stones : List Point) : Bool :=
  stones.any (fun p => (neighbours size p).any (fun q => cell cells (index size q) == none))

def removePoints (size : Nat) (cells : Array (Option Color)) (stones : List Point) : Array (Option Color) :=
  stones.foldl (fun cs p => cs.setIfInBounds (index size p) none) cells

def captureAdjacent (b : Board) (placed : Point) (cells : Array (Option Color)) : Array (Option Color) × Nat :=
  let enemy := b.next.other
  let rec go (todo : List Point) (cs : Array (Option Color)) (removed : Nat) : Array (Option Color) × Nat :=
    match todo with
    | [] => (cs, removed)
    | q :: rest =>
      match cell cs (index b.size q) with
      | some c =>
        if c == enemy then
          let stones := group b.size cs q
          if hasLiberty b.size cs stones then go rest cs removed
          else go rest (removePoints b.size cs stones) (removed + stones.length)
        else go rest cs removed
      | none => go rest cs removed
  go (neighbours b.size placed) cells 0

def boardEqual (a b : Array (Option Color)) : Bool := a.toList == b.toList

def applyPlay (b : Board) (p : Point) : ApplyResult :=
  if !inBounds b p then .rejected b .outOfBounds
  else if (cell b.cells (index b.size p)).isSome then .rejected b .occupied
  else
    let placed := b.cells.setIfInBounds (index b.size p) (some b.next)
    let (captured, count) := captureAdjacent b p placed
    let own := group b.size captured p
    if !hasLiberty b.size captured own then .rejected b .suicide
    else if b.previous.any (fun prior => boardEqual prior captured) then .rejected b .ko
    else
      let cb := if b.next == .black then b.capturesBlack + count else b.capturesBlack
      let cw := if b.next == .white then b.capturesWhite + count else b.capturesWhite
      .accepted { b with
        cells := captured
        next := b.next.other
        capturesBlack := cb
        capturesWhite := cw
        lastMove := some { kind := false, point := some p, color := b.next }
        moveNumber := b.moveNumber + 1
        previous := some b.cells }

def apply (b : Board) : Action → ApplyResult
  | .pass => .accepted { b with
      next := b.next.other
      lastMove := some { kind := true, point := none, color := b.next }
      moveNumber := b.moveNumber + 1
      previous := none }
  | .play p => applyPlay b p

/-- Passing changes only turn metadata and deliberately clears the ko comparison board. -/
theorem pass_progresses (b : Board) :
    apply b .pass = .accepted { b with
      next := b.next.other
      lastMove := some { kind := true, point := none, color := b.next }
      moveNumber := b.moveNumber + 1
      previous := none } := by rfl

/-- Rejections are state-preserving, not merely error-producing. -/
theorem rejected_preserves (b b' : Board) (p : Point) (e : Error)
    (h : apply b (.play p) = .rejected b' e) : b' = b := by
  simp only [apply, applyPlay] at h
  split at h <;> try (cases h; rfl)
  split at h <;> try (cases h; rfl)
  split at h <;> try (cases h; rfl)
  split at h <;> cases h <;> rfl

/-- An accepted turn always changes the player and increments the move number. -/
theorem accepted_progresses (b b' : Board) (a : Action)
    (h : apply b a = .accepted b') : b'.next = b.next.other ∧ b'.moveNumber = b.moveNumber + 1 := by
  cases a with
  | pass =>
    simp only [apply] at h
    cases h
    exact ⟨rfl, rfl⟩
  | play p =>
    simp only [apply, applyPlay] at h
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    cases h
    exact ⟨rfl, rfl⟩

theorem accepted_play_is_legal (b b' : Board) (p : Point)
    (h : apply b (.play p) = .accepted b') :
    inBounds b p = true ∧ (cell b.cells (index b.size p)).isSome = false ∧
      hasLiberty b.size b'.cells (group b.size b'.cells p) = true ∧
      b.previous.any (fun prior => boardEqual prior b'.cells) = false := by
  simp only [apply, applyPlay] at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  cases h
  simp_all

end GobanRef

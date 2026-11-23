import GobanRef

/-!
# Counting a finished game

A reference for the counting in `src/game.mjs` and `src/scoring.mjs`. The players agree a
status for every group: alive, dead or seki (`Settings.status`, by point; a point with no
status is alive). Dead stones are taken off the board; then every empty point belongs to
the empty region around it, which is one side's territory when it borders only that side's
stones. Otherwise the point is neutral (dame).

Seki: under territory rules (Japanese), the empty regions a seki group touches count for
nobody, which covers both its eyes and the liberties it shares. Under area rules (Chinese)
seki changes nothing: seki eyes count for their owner, and shared liberties border both
colours anyway.

- Territory rules: territory, plus captures, plus dead stones taken off, with komi for White.
- Area rules: living stones plus territory, with komi for White, plus a point for each
  handicap stone (Black's extra stones would otherwise count for Black).

Scores are in half points (`komi2` is twice the komi), so a komi of 6.5 stays exact.

The theorems at the end show that counting covers every point on the board exactly
once, and that under area rules the two scores and the neutral points always add up
to the whole board plus komi and handicap compensation. `GobanRef.Seki`,
`GobanRef.Region` and `GobanRef.Rules` prove more about it.
-/

namespace GobanRef.Score

inductive Rules where
  | territory | area
  deriving DecidableEq, Repr

/-- A group's life status, as the players agree it while scoring. -/
inductive Status where
  | alive | dead | seki
  deriving DecidableEq, Repr

/-- The empty points connected to `start` through empty points: `group`'s search, for empty points. -/
def emptyRegion (size : Nat) (cells : Array (Option Color)) (start : Point) : List Point :=
  let rec go (fuel : Nat) (todo seen : List Point) : List Point :=
    match fuel, todo with
    | 0, _ | _, [] => seen
    | fuel + 1, p :: rest =>
      if seen.any (samePoint p) || (cell cells (index size p)).isSome then go fuel rest seen
      else go fuel (neighbours size p ++ rest) (p :: seen)
  if (cell cells (index size start)).isSome then [] else
    -- The initial point and at most four queued neighbours per visited cell, as in `group`.
    go (1 + 4 * (size * size)) [start] []

/-- The colours of the stones next to a region. -/
def borders (size : Nat) (cells : Array (Option Color)) (region : List Point) : List Color :=
  region.foldr (fun p acc => (neighbours size p).filterMap (fun q => cell cells (index size q)) ++ acc) []

/--
Who an empty point counts for: the one colour bordering its region, unless `neutral` says
the region counts for nobody.
-/
def owner (size : Nat) (cells : Array (Option Color)) (neutral : List Point → Bool) (p : Point) : Option Color :=
  let region := emptyRegion size cells p
  let colours := borders size cells region
  if neutral region then none
  else if !colours.isEmpty && colours.all (· == .black) then some .black
  else if !colours.isEmpty && colours.all (· == .white) then some .white
  else none

/-- What a point counts as once dead stones are off the board. -/
inductive Kind where
  | stone (c : Color)
  | territory (c : Color)
  | neutral
  deriving DecidableEq

def kindAt (size : Nat) (cells : Array (Option Color)) (neutral : List Point → Bool) (p : Point) : Kind :=
  match cell cells (index size p) with
  | some c => .stone c
  | none => match owner size cells neutral p with
    | some c => .territory c
    | none => .neutral

structure Count where
  stonesBlack : Nat := 0
  stonesWhite : Nat := 0
  territoryBlack : Nat := 0
  territoryWhite : Nat := 0
  neutral : Nat := 0
  deriving Repr

def Count.total (c : Count) : Nat :=
  c.stonesBlack + c.stonesWhite + c.territoryBlack + c.territoryWhite + c.neutral

/-- Counts one more point of the given kind. -/
def Count.add (c : Count) : Kind → Count
  | .stone .black => { c with stonesBlack := c.stonesBlack + 1 }
  | .stone .white => { c with stonesWhite := c.stonesWhite + 1 }
  | .territory .black => { c with territoryBlack := c.territoryBlack + 1 }
  | .territory .white => { c with territoryWhite := c.territoryWhite + 1 }
  | .neutral => { c with neutral := c.neutral + 1 }

def tally (f : Point → Kind) : List Point → Count → Count
  | [], c => c
  | p :: rest, c => tally f rest (c.add (f p))

/-- Every point of the board, row by row. -/
def points (size : Nat) : List Point :=
  (List.range (size * size)).map fun i => { x := i % size, y := i / size }

def count (size : Nat) (cells : Array (Option Color)) (neutral : List Point → Bool) : Count :=
  tally (kindAt size cells neutral) (points size) {}

structure Settings where
  rules : Rules
  /-- Twice the komi, so half points stay exact. -/
  komi2 : Int
  capturesBlack : Nat
  capturesWhite : Nat
  /-- Each stone's status, as the players agreed it; a stone with none listed is alive. -/
  status : Point → Status := fun _ => .alive
  /-- Black's handicap stones; area rules give White a point for each. -/
  handicap : Nat := 0

/-- The points marked dead. Each point of the board is listed once, so a stone is one prisoner. -/
def deadPoints (size : Nat) (s : Settings) : List Point :=
  (points size).filter (fun p => s.status p == .dead)

/-- The board with dead stones taken off. -/
def aliveCells (size : Nat) (cells : Array (Option Color)) (s : Settings) : Array (Option Color) :=
  removePoints size cells (deadPoints size s)

/-- A region touches a seki group: one of its points is next to a living stone marked seki. -/
def touchesSeki (size : Nat) (cells : Array (Option Color)) (s : Settings) (region : List Point) : Bool :=
  region.any fun q => (neighbours size q).any fun r => (cell cells (index size r)).isSome && s.status r == .seki

/-- Under territory rules, the empty regions a seki group touches count for nobody. -/
def neutralRegion (size : Nat) (cells : Array (Option Color)) (s : Settings) (region : List Point) : Bool :=
  s.rules == .territory && touchesSeki size (aliveCells size cells s) s region

/-- A side's prisoners under territory rules: its captures, plus the other side's dead stones. -/
def prisoners (size : Nat) (cells : Array (Option Color)) (s : Settings) (c : Color) : Nat :=
  (match c with | .black => s.capturesBlack | .white => s.capturesWhite) +
    (deadPoints size s).countP (fun p => cell cells (index size p) == some c.other)

structure Result where
  /-- Scores in half points; White's includes komi. -/
  black2 : Int
  white2 : Int
  count : Count
  deriving Repr

def score (size : Nat) (cells : Array (Option Color)) (s : Settings) : Result :=
  let c := count size (aliveCells size cells s) (neutralRegion size cells s)
  match s.rules with
  | .territory =>
    { black2 := 2 * ((c.territoryBlack + prisoners size cells s .black : Nat) : Int)
      white2 := 2 * ((c.territoryWhite + prisoners size cells s .white : Nat) : Int) + s.komi2
      count := c }
  | .area =>
    { black2 := 2 * ((c.stonesBlack + c.territoryBlack : Nat) : Int)
      white2 := 2 * ((c.stonesWhite + c.territoryWhite + s.handicap : Nat) : Int) + s.komi2
      count := c }

/-! ## Every point counted once -/

theorem Count.total_add (c : Count) (k : Kind) : (c.add k).total = c.total + 1 := by
  cases k with
  | stone col => cases col <;> simp [Count.add, Count.total] <;> omega
  | territory col => cases col <;> simp [Count.add, Count.total] <;> omega
  | neutral => simp [Count.add, Count.total]; omega

theorem total_tally (f : Point → Kind) : ∀ (l : List Point) (c : Count), (tally f l c).total = c.total + l.length
  | [], c => by simp [tally]
  | p :: rest, c => by
    rw [tally, total_tally f rest, Count.total_add]
    simp
    omega

theorem length_points (size : Nat) : (points size).length = size * size := by
  simp [points]

/-- Counting gives every point of the board exactly one kind: stone, territory, or neutral. -/
theorem count_total (size : Nat) (cells : Array (Option Color)) (neutral : List Point → Bool) :
    (count size cells neutral).total = size * size := by
  rw [count, total_tally, length_points]
  simp [Count.total]

/-- With group statuses, including seki, every point is still counted exactly once. -/
theorem score_count_total (size : Nat) (cells : Array (Option Color)) (s : Settings) :
    (score size cells s).count.total = size * size := by
  cases h : s.rules <;> simp only [score, h] <;> exact count_total ..

/--
Under area rules nothing is counted twice or missed: Black's and White's scores and the
neutral points add up to the whole board, plus komi and the handicap compensation.
-/
theorem area_scores_cover_board (size : Nat) (cells : Array (Option Color)) (s : Settings)
    (h : s.rules = .area) :
    (score size cells s).black2 + (score size cells s).white2 + 2 * ((score size cells s).count.neutral : Int)
      = 2 * ((size * size : Nat) : Int) + s.komi2 + 2 * (s.handicap : Int) := by
  have total := count_total size (aliveCells size cells s) (neutralRegion size cells s)
  simp only [Count.total] at total
  simp only [score, h]
  omega

/-- Komi only moves White's score, by exactly the komi. -/
theorem komi_moves_white_only (size : Nat) (cells : Array (Option Color)) (s : Settings) (k : Int) :
    (score size cells { s with komi2 := k }).black2 = (score size cells s).black2 ∧
    (score size cells { s with komi2 := k }).white2 = (score size cells s).white2 - s.komi2 + k := by
  -- Komi changes neither which stones are dead nor which regions count for nobody.
  have hn : neutralRegion size cells { s with komi2 := k } = neutralRegion size cells s := rfl
  have ha : aliveCells size cells { s with komi2 := k } = aliveCells size cells s := rfl
  have hp : ∀ c, prisoners size cells { s with komi2 := k } c = prisoners size cells s c := fun _ => rfl
  simp only [score, hn, ha, hp]
  cases s.rules <;> dsimp only <;> exact ⟨rfl, by omega⟩

end GobanRef.Score

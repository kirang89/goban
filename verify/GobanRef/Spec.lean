import GobanRef

/-!
# Declarative rules

These definitions state what the reference model computes without using its
search code (`neighbours`, `group`, `hasLiberty`). They share only the board
representation: a row-major array, where the point `(x, y)` is stored at
`y * size + x`, as `GobanRef.index` and `GobanRef.cell` already define.

`GobanRef.Group` proves that the executable functions agree with these
definitions.
-/

namespace GobanRef.Spec

/-- The point is on a `size` × `size` board. -/
def InBounds (size : Nat) (p : Point) : Prop := p.x < size ∧ p.y < size

/-- Two points on the board share an edge: one coordinate is equal and the other differs by one. -/
def Adjacent (size : Nat) (p q : Point) : Prop :=
  InBounds size p ∧ InBounds size q ∧
    ((p.x = q.x ∧ (p.y + 1 = q.y ∨ q.y + 1 = p.y)) ∨
     (p.y = q.y ∧ (p.x + 1 = q.x ∨ q.x + 1 = p.x)))

/-- What occupies a point on the board, if anything. -/
def stoneAt (size : Nat) (cells : Array (Option Color)) (p : Point) : Option Color :=
  cell cells (index size p)

/--
`Connected size cells p q`: `q` can be reached from the on-board point `p` by
steps between adjacent points that all hold the same thing as `p`.
For a stone at `p`, these points are its group (its chain).
-/
inductive Connected (size : Nat) (cells : Array (Option Color)) (p : Point) : Point → Prop
  | refl : InBounds size p → Connected size cells p p
  | step {q r : Point} : Connected size cells p q → Adjacent size q r →
      stoneAt size cells r = stoneAt size cells p → Connected size cells p r

/-- The group of the stone at `p` has at least one empty point next to it. -/
def HasLiberty (size : Nat) (cells : Array (Option Color)) (p : Point) : Prop :=
  ∃ q r, Connected size cells p q ∧ Adjacent size q r ∧ stoneAt size cells r = none

/--
`EmptyRegion size cells p q`: `p` is an empty point and `q` can be reached from it through
adjacent empty points. Given the board with dead stones taken off, these points are the
region that counting gives to one side, or to nobody.
-/
def EmptyRegion (size : Nat) (cells : Array (Option Color)) (p q : Point) : Prop :=
  stoneAt size cells p = none ∧ Connected size cells p q

end GobanRef.Spec

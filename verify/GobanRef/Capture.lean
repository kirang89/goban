import GobanRef
import GobanRef.Spec
import GobanRef.Group
import GobanRef.Score
import GobanRef.Seki

/-!
# Captures and balance

What an accepted placement does to the board, against the specification in `GobanRef.Spec`.
`placed b p` is the board with the mover's stone put on `p`, before anything is captured.

* `accepted_captures`: an accepted move removes exactly the opponent groups next to the new
  stone that it left without liberties, and nothing else.
* `accepted_keeps_mover`: it never removes the mover's stones.
* `accepted_balance`: stones after the move are stones before, plus one, minus the number
  captured, and the mover's capture count rises by exactly that number.
* `accepted_all_have_liberties`: if every group had a liberty before the move, every group has
  one after it. `reachable_all_have_liberties`: so on every board reached from an empty one.
-/

namespace GobanRef.Capture

open GobanRef Spec Group

/-! ## Connection -/

theorem _root_.GobanRef.Spec.Adjacent.symm {size : Nat} {p q : Point} (h : Adjacent size p q) : Adjacent size q p := by
  obtain ⟨hp, hq, h⟩ := h
  refine ⟨hq, hp, ?_⟩
  rcases h with ⟨hx, hy | hy⟩ | ⟨hy, hx | hx⟩
  · exact Or.inl ⟨hx.symm, Or.inr hy⟩
  · exact Or.inl ⟨hx.symm, Or.inl hy⟩
  · exact Or.inr ⟨hy.symm, Or.inr hx⟩
  · exact Or.inr ⟨hy.symm, Or.inl hx⟩

theorem _root_.GobanRef.Spec.Connected.trans {size : Nat} {cells : Array (Option Color)} {p q r : Point}
    (hpq : Connected size cells p q) (hqr : Connected size cells q r) : Connected size cells p r := by
  induction hqr with
  | refl _ => exact hpq
  | step _ hadj he ih => exact Connected.step ih hadj (he.trans hpq.stoneAt_eq)

theorem _root_.GobanRef.Spec.Connected.symm {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (h : Connected size cells p q) : Connected size cells q p := by
  induction h with
  | refl hp => exact Connected.refl hp
  | step hpq hadj he ih =>
    -- The new point steps back to the last one, which reaches `p`.
    have back : Connected size _ _ _ := Connected.step (Connected.refl hadj.inBounds_right) hadj.symm
      (hpq.stoneAt_eq.trans he.symm)
    exact back.trans ih

theorem _root_.GobanRef.Spec.Connected.start_inBounds {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (h : Connected size cells p q) : InBounds size p := by
  induction h with
  | refl hp => exact hp
  | step _ _ _ ih => exact ih

/-- Points in one group have liberties together. -/
theorem _root_.GobanRef.Spec.HasLiberty.of_connected {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (hpq : Connected size cells p q) (h : HasLiberty size cells p) : HasLiberty size cells q := by
  obtain ⟨x, y, hx, hadj, he⟩ := h
  exact ⟨x, y, hpq.symm.trans hx, hadj, he⟩

/-! ## Taking stones off -/

theorem cell_setIfInBounds_none (cells : Array (Option Color)) (i : Nat) :
    cell (cells.setIfInBounds i none) i = none := by
  simp only [cell, Array.getElem?_setIfInBounds_self]
  split <;> rfl

/-- After `removePoints`, a point listed is empty and any other is as it was. -/
theorem stoneAt_removePoints {size : Nat} {x : Point} (hx : InBounds size x) :
    ∀ (l : List Point) (cells : Array (Option Color)), (∀ q ∈ l, InBounds size q) →
      stoneAt size (removePoints size cells l) x = if x ∈ l then none else stoneAt size cells x
  | [], cells, _ => by simp [removePoints, stoneAt]
  | q :: rest, cells, hl => by
    have ih := stoneAt_removePoints hx rest (cells.setIfInBounds (index size q) none)
      (fun r hr => hl r (List.mem_cons_of_mem q hr))
    simp only [removePoints, List.foldl_cons] at ih ⊢
    rw [ih]
    by_cases hin : x ∈ rest
    · simp [hin]
    · by_cases hq : x = q
      · subst hq
        simp [hin, stoneAt, cell_setIfInBounds_none]
      · have hne : index size q ≠ index size x := fun e => hq (index_inj hx (hl q (List.mem_cons_self ..)) e.symm)
        simp [hin, hq, stoneAt, cell, Array.getElem?_setIfInBounds_ne hne]

/-! ## The capture loop -/

/-- The board with the mover's stone on `p`, before captures. -/
def placed (b : Board) (p : Point) : Array (Option Color) := b.cells.setIfInBounds (index b.size p) (some b.next)

/--
What holds while the capture loop works through the new stone's neighbours: `cs` is the board
`P` with the points `R` taken off, and `removed` counts them. `R` is a union of whole opponent
groups with no liberties, each next to the new stone; and every neighbour already looked at
that started such a group has been taken off.
-/
structure Inv (size : Nat) (P : Array (Option Color)) (p : Point) (enemy : Color)
    (seen : List Point) (cs : Array (Option Color)) (removed : Nat) (R : List Point) : Prop where
  nodup : R.Nodup
  inBounds : ∀ r ∈ R, InBounds size r
  count : removed = R.length
  cells : ∀ x, InBounds size x → stoneAt size cs x = if x ∈ R then none else stoneAt size P x
  dead : ∀ r ∈ R, stoneAt size P r = some enemy ∧ ¬HasLiberty size P r ∧
    ∃ n, Adjacent size p n ∧ Connected size P n r
  closed : ∀ r ∈ R, ∀ x, Connected size P r x → x ∈ R
  done : ∀ n ∈ seen, stoneAt size P n = some enemy → ¬HasLiberty size P n → n ∈ R

/-- Away from `R`, connection is the same on `cs` and on `P`. -/
theorem connected_same {size : Nat} {P cs : Array (Option Color)} {p : Point} {enemy : Color} {seen : List Point}
    {removed : Nat} {R : List Point} (inv : Inv size P p enemy seen cs removed R) {q : Point}
    (hq : q ∉ R) (hqs : stoneAt size P q = some enemy) (x : Point) :
    Connected size cs q x ↔ Connected size P q x := by
  have same : ∀ z, InBounds size z → z ∉ R → stoneAt size cs z = stoneAt size P z := fun z hz hzR => by
    simp [inv.cells z hz, hzR]
  constructor
  · intro h
    induction h with
    | refl hb => exact Connected.refl hb
    | step h1 hadj he ih =>
      rename_i y z
      have hqb := h1.start_inBounds
      have hz := hadj.inBounds_right
      rw [same q hqb hq, hqs] at he
      have hzR : z ∉ R := by
        intro hz'
        rw [inv.cells z hz, if_pos hz'] at he
        cases he
      rw [same z hz hzR, ← hqs] at he
      exact Connected.step ih hadj he
  · intro h
    induction h with
    | refl hb => exact Connected.refl hb
    | step h1 hadj he ih =>
      rename_i y z
      have hqb := h1.start_inBounds
      have hz := hadj.inBounds_right
      have hzR : z ∉ R := fun hz' => hq (inv.closed z hz' q (Connected.step h1 hadj he).symm)
      have he' : stoneAt size cs z = stoneAt size cs q := by
        rw [same z hz hzR, same q hqb hq, he]
      exact Connected.step ih hadj he'

/-- Away from `R`, a group has a liberty on `cs` exactly when it has one on `P`. -/
theorem hasLiberty_same {size : Nat} {P cs : Array (Option Color)} {p : Point} {enemy : Color} {seen : List Point}
    {removed : Nat} {R : List Point} (inv : Inv size P p enemy seen cs removed R) {q : Point}
    (hq : q ∉ R) (hqs : stoneAt size P q = some enemy) :
    HasLiberty size cs q ↔ HasLiberty size P q := by
  constructor
  · rintro ⟨y, z, hy, hadj, hz⟩
    have hyP := (connected_same inv hq hqs y).mp hy
    have hzb := hadj.inBounds_right
    by_cases hzR : z ∈ R
    · -- A taken-off point next to the group would join the group to `R`.
      exfalso
      have hzs := (inv.dead z hzR).1
      have hys : stoneAt size P y = some enemy := hyP.stoneAt_eq.trans hqs
      have : Connected size P q z := Connected.step hyP hadj (hzs.trans hqs.symm)
      exact hq (inv.closed z hzR q this.symm)
    · refine ⟨y, z, hyP, hadj, ?_⟩
      rw [inv.cells z hzb, if_neg hzR] at hz
      exact hz
  · rintro ⟨y, z, hy, hadj, hz⟩
    have hzb := hadj.inBounds_right
    have hzR : z ∉ R := fun hz' => by
      have := (inv.dead z hz').1
      rw [hz] at this
      cases this
    refine ⟨y, z, (connected_same inv hq hqs y).mpr hy, hadj, ?_⟩
    rw [inv.cells z hzb, if_neg hzR]
    exact hz


theorem inv_skip {size : Nat} {P cs : Array (Option Color)} {p : Point} {enemy : Color} {seen : List Point}
    {removed : Nat} {R : List Point} (inv : Inv size P p enemy seen cs removed R) {q : Point}
    (hq : stoneAt size P q = some enemy → ¬HasLiberty size P q → q ∈ R) :
    Inv size P p enemy (seen ++ [q]) cs removed R := by
  refine ⟨inv.nodup, inv.inBounds, inv.count, inv.cells, inv.dead, inv.closed, ?_⟩
  intro n hn
  rcases List.mem_append.mp hn with hn | hn
  · exact inv.done n hn
  · simp only [List.mem_singleton] at hn
    subst hn
    exact hq

/-- Each step of the capture loop keeps the invariant. -/
theorem go_inv (b : Board) (P : Array (Option Color)) (p : Point) (enemy : Color) :
    ∀ (todo seen : List Point) (cs : Array (Option Color)) (removed : Nat) (R : List Point),
      (∀ q ∈ todo, Adjacent b.size p q) →
      Inv b.size P p enemy seen cs removed R →
      ∃ R', Inv b.size P p enemy (seen ++ todo) (captureAdjacent.go b enemy todo cs removed).1
        (captureAdjacent.go b enemy todo cs removed).2 R'
  | [], seen, cs, removed, R, _, inv => by
    rw [captureAdjacent.go.eq_def]
    exact ⟨R, by simpa using inv⟩
  | q :: rest, seen, cs, removed, R, hadj, inv => by
    have hqa := hadj q (List.mem_cons_self ..)
    have hqb := hqa.inBounds_right
    have hrest : ∀ x ∈ rest, Adjacent b.size p x := fun x hx => hadj x (List.mem_cons_of_mem q hx)
    have hseen : seen ++ q :: rest = (seen ++ [q]) ++ rest := by simp
    rw [captureAdjacent.go.eq_def, hseen]
    simp only
    have hcs := inv.cells q hqb
    -- `q`, unless taken off already, holds what it holds on `P`.
    cases hc : cell cs (index b.size q) with
    | none =>
      simp only
      apply go_inv b P p enemy rest _ cs removed R hrest
      apply inv_skip inv
      intro hqs _
      by_cases hqR : q ∈ R
      · exact hqR
      · exfalso
        simp only [stoneAt, hc, hqR, if_false] at hcs hqs
        rw [← hcs] at hqs
        cases hqs
    | some c =>
      simp only
      have hqR : q ∉ R := fun hqR => by simp [stoneAt, hc, hqR] at hcs
      have hPq : stoneAt b.size P q = some c := by simp only [stoneAt, hc, hqR, if_false] at hcs; exact hcs.symm
      by_cases he : (c == enemy) = true
      · have hce : c = enemy := by simpa using he
        subst hce
        simp only [he, if_true]
        have hlib : hasLiberty b.size cs (group b.size cs q) = true ↔ HasLiberty b.size P q :=
          (hasLiberty_group_iff hqb (by simp [stoneAt, hc])).trans (hasLiberty_same inv hqR hPq)
        by_cases hl : hasLiberty b.size cs (group b.size cs q) = true
        · simp only [hl, if_true]
          apply go_inv b P p c rest _ cs removed R hrest
          exact inv_skip inv (fun _ hno => absurd (hlib.mp hl) hno)
        · simp only [hl, Bool.false_eq_true, if_false]
          have hnolib : ¬HasLiberty b.size P q := fun h => hl (hlib.mpr h)
          -- Take the whole group off.
          have hmem : ∀ x, x ∈ group b.size cs q ↔ Connected b.size P q x := fun x => by
            rw [mem_group_iff hqb, connected_same inv hqR hPq x]
            simp [stoneAt, hc]
          apply go_inv b P p c rest _ _ _ (group b.size cs q ++ R) hrest
          refine ⟨?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
          · simp only [List.Nodup, List.pairwise_append]
            refine ⟨group_nodup _ _ hqb, inv.nodup, ?_⟩
            intro x hx y hy hxy
            subst hxy
            exact hqR (inv.closed x hy q ((hmem x).mp hx).symm)
          · intro r hr
            rcases List.mem_append.mp hr with hr | hr
            · exact ((hmem r).mp hr).inBounds
            · exact inv.inBounds r hr
          · rw [inv.count, List.length_append]; omega
          · intro x hx
            rw [stoneAt_removePoints hx _ _ (fun r hr => ((hmem r).mp hr).inBounds), inv.cells x hx]
            by_cases h1 : x ∈ group b.size cs q
            · simp [h1]
            · by_cases h2 : x ∈ R <;> simp [h1, h2]
          · intro r hr
            rcases List.mem_append.mp hr with hr | hr
            · have hconn := (hmem r).mp hr
              refine ⟨hconn.stoneAt_eq.trans hPq, fun h => hnolib (h.of_connected hconn.symm), q, hqa, hconn⟩
            · exact inv.dead r hr
          · intro r hr x hx
            rcases List.mem_append.mp hr with hr | hr
            · exact List.mem_append.mpr (Or.inl ((hmem x).mpr (((hmem r).mp hr).trans hx)))
            · exact List.mem_append.mpr (Or.inr (inv.closed r hr x hx))
          · intro n hn hns hnl
            rcases List.mem_append.mp hn with hn | hn
            · exact List.mem_append.mpr (Or.inr (inv.done n hn hns hnl))
            · simp only [List.mem_singleton] at hn
              subst hn
              exact List.mem_append.mpr (Or.inl ((hmem n).mpr (Connected.refl hqb)))
      · simp only [he, Bool.false_eq_true, if_false]
        apply go_inv b P p enemy rest _ cs removed R hrest
        apply inv_skip inv
        intro hqs _
        rw [hPq] at hqs
        cases hqs
        exact absurd (by simp) he

/-- The capture loop, run on the new stone's neighbours from `placed b p`, ends with the invariant. -/
theorem captureAdjacent_inv (b : Board) (p : Point) (hp : InBounds b.size p) :
    ∃ R, Inv b.size (placed b p) p b.next.other (neighbours b.size p)
      (captureAdjacent b p (placed b p)).1 (captureAdjacent b p (placed b p)).2 R := by
  have start : Inv b.size (placed b p) p b.next.other [] (placed b p) 0 [] :=
    ⟨List.nodup_nil, by simp, rfl, by simp, by simp, by simp, by simp⟩
  have := go_inv b (placed b p) p b.next.other (neighbours b.size p) [] (placed b p) 0 [] (fun q hq => (mem_neighbours hp).mp hq) start
  simpa [captureAdjacent] using this

/-- What an accepted placement is, from `applyPlay`. -/
theorem accepted_play (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') :
    InBounds b.size p ∧ stoneAt b.size b.cells p = none ∧ b'.size = b.size ∧
    b'.cells = (captureAdjacent b p (placed b p)).1 ∧
    b'.capturesBlack = b.capturesBlack + (if b.next = .black then (captureAdjacent b p (placed b p)).2 else 0) ∧
    b'.capturesWhite = b.capturesWhite + (if b.next = .white then (captureAdjacent b p (placed b p)).2 else 0) := by
  obtain ⟨hin, hempty, _, _⟩ := accepted_play_is_legal b b' p h
  simp only [apply, applyPlay] at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  cases h
  rename_i heq _ _ _ _
  refine ⟨by simpa [inBounds] using hin, by cases hc : cell b.cells (index b.size p) <;> simp_all [stoneAt], rfl, ?_, ?_, ?_⟩
  · rfl
  all_goals (cases hn : b.next <;> simp [hn, placed])


/-! ## What an accepted move removes -/

/-- `x` is in an opponent group next to the new stone that the stone left without liberties. -/
def Captured (size : Nat) (P : Array (Option Color)) (p : Point) (enemy : Color) (x : Point) : Prop :=
  ∃ n, Adjacent size p n ∧ stoneAt size P n = some enemy ∧ ¬HasLiberty size P n ∧ Connected size P n x

/-- The points the capture loop takes off are exactly the captured ones. -/
theorem mem_R_iff {b : Board} {p : Point} (hp : InBounds b.size p) {cs : Array (Option Color)} {removed : Nat}
    {R : List Point} (inv : Inv b.size (placed b p) p b.next.other (neighbours b.size p) cs removed R) (x : Point) :
    x ∈ R ↔ Captured b.size (placed b p) p b.next.other x := by
  constructor
  · intro hx
    obtain ⟨hxs, hxl, n, hadj, hconn⟩ := inv.dead x hx
    exact ⟨n, hadj, hconn.stoneAt_eq.symm.trans hxs, fun h => hxl (h.of_connected hconn), hconn⟩
  · rintro ⟨n, hadj, hns, hnl, hconn⟩
    exact inv.closed n (inv.done n ((mem_neighbours hp).mpr hadj) hns hnl) x hconn

/--
An accepted move removes exactly the opponent groups next to the new stone that it left without
liberties: their points are empty afterwards, and every other point is as it was once the stone
was placed.
-/
theorem accepted_captures (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') (x : Point)
    (hx : InBounds b.size x) :
    (Captured b.size (placed b p) p b.next.other x →
      stoneAt b.size (placed b p) x = some b.next.other ∧ stoneAt b.size b'.cells x = none) ∧
    (¬Captured b.size (placed b p) p b.next.other x → stoneAt b.size b'.cells x = stoneAt b.size (placed b p) x) := by
  obtain ⟨hp, _, _, hcells, _, _⟩ := accepted_play b b' p h
  obtain ⟨R, inv⟩ := captureAdjacent_inv b p hp
  have hb' := inv.cells x hx
  rw [← hcells] at hb'
  constructor
  · intro hc
    have hxR := (mem_R_iff hp inv x).mpr hc
    exact ⟨(inv.dead x hxR).1, by simp [hb', hxR]⟩
  · intro hc
    have hxR : x ∉ R := fun hxR => hc ((mem_R_iff hp inv x).mp hxR)
    simp [hb', hxR]

/-- An accepted move never removes the mover's stones. -/
theorem accepted_keeps_mover (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') (x : Point)
    (hx : InBounds b.size x) (hm : stoneAt b.size (placed b p) x = some b.next) :
    stoneAt b.size b'.cells x = some b.next := by
  have := accepted_captures b b' p h x hx
  by_cases hc : Captured b.size (placed b p) p b.next.other x
  · have := (this.1 hc).1
    rw [hm] at this
    cases hn : b.next <;> simp [hn, Color.other] at this
  · rw [this.2 hc, hm]

/-! ## Counting stones -/

/-- How many stones are on the board. -/
def stones (size : Nat) (cells : Array (Option Color)) : Nat :=
  (Score.points size).countP fun x => (stoneAt size cells x).isSome

theorem mem_points_iff {size : Nat} {x : Point} : x ∈ Score.points size ↔ InBounds size x := by
  constructor
  · exact Seki.mem_points
  · intro hx
    obtain ⟨hxx, hxy⟩ := hx
    simp only [Score.points, List.mem_map, List.mem_range]
    refine ⟨x.y * size + x.x, ?_, ?_⟩
    · have : x.y * size + size ≤ size * size := by
        have := Nat.mul_le_mul_right size (Nat.succ_le_of_lt hxy)
        rw [Nat.succ_mul, Nat.mul_comm size size] at this
        exact this
      omega
    · have hpos : 0 < size := by omega
      have hmod : (x.y * size + x.x) % size = x.x := by
        rw [Nat.mul_comm, Nat.mul_add_mod]; exact Nat.mod_eq_of_lt hxx
      have hdiv : (x.y * size + x.x) / size = x.y := by
        rw [Nat.mul_comm, Nat.mul_add_div hpos, Nat.div_eq_of_lt hxx]; simp
      cases x; simp_all

theorem nodup_map_on {α β : Type} (f : α → β) :
    ∀ (l : List α), l.Nodup → (∀ x ∈ l, ∀ y ∈ l, f x = f y → x = y) → (l.map f).Nodup
  | [], _, _ => List.nodup_nil
  | a :: l, hnd, hinj => by
    rw [List.nodup_cons] at hnd
    rw [List.map_cons, List.nodup_cons]
    refine ⟨?_, nodup_map_on f l hnd.2 (fun x hx y hy => hinj x (List.mem_cons_of_mem a hx) y (List.mem_cons_of_mem a hy))⟩
    intro hm
    obtain ⟨x, hx, e⟩ := List.mem_map.mp hm
    exact hnd.1 (hinj x (List.mem_cons_of_mem a hx) a (List.mem_cons_self ..) e ▸ hx)

theorem points_nodup (size : Nat) : (Score.points size).Nodup := by
  -- Distinct indices below size² give distinct points.
  simp only [Score.points]
  apply nodup_map_on _ _ List.nodup_range
  intro i hi j hj e
  simp only [List.mem_range] at hi hj
  have hpos : 0 < size := by
    rcases Nat.eq_zero_or_pos size with h0 | h0
    · subst h0; simp at hi
    · exact h0
  simp only [Point.mk.injEq] at e
  have := Nat.div_add_mod i size
  have := Nat.div_add_mod j size
  rw [e.1, e.2] at *
  omega

theorem countP_or_disjoint {α : Type} (f g : α → Bool) :
    ∀ (l : List α), (∀ x ∈ l, ¬(f x = true ∧ g x = true)) →
      l.countP (fun x => f x || g x) = l.countP f + l.countP g
  | [], _ => rfl
  | a :: l, h => by
    have ih := countP_or_disjoint f g l (fun x hx => h x (List.mem_cons_of_mem a hx))
    have ha := h a (List.mem_cons_self ..)
    simp only [List.countP_cons, ih]
    cases hf : f a <;> cases hg : g a <;> simp_all <;> omega

theorem countP_eq_one {α : Type} [DecidableEq α] (a : α) :
    ∀ (l : List α), l.Nodup → a ∈ l → l.countP (fun x => decide (x = a)) = 1
  | [], _, h => by simp at h
  | b :: l, hnd, h => by
    rw [List.nodup_cons] at hnd
    simp only [List.countP_cons]
    by_cases hb : b = a
    · subst hb
      have : l.countP (fun x => decide (x = b)) = 0 := by
        rw [List.countP_eq_zero]
        intro x hx hxb
        simp only [decide_eq_true_eq] at hxb
        subst hxb
        exact hnd.1 hx
      simp [this]
    · have ha : a ∈ l := by
        rcases List.mem_cons.mp h with h | h
        · exact absurd h.symm hb
        · exact h
      simp [hb, countP_eq_one a l hnd.2 ha]

/-- A list of distinct members of `l` has as many members as `l` has points in it. -/
theorem countP_mem {α : Type} [DecidableEq α] (l : List α) (hl : l.Nodup) :
    ∀ (R : List α), R.Nodup → (∀ r ∈ R, r ∈ l) → l.countP (fun x => decide (x ∈ R)) = R.length
  | [], _, _ => by simp
  | a :: R, hR, hsub => by
    rw [List.nodup_cons] at hR
    have split : l.countP (fun x => decide (x ∈ a :: R)) =
        l.countP (fun x => decide (x = a) || decide (x ∈ R)) := by
      apply List.countP_congr; intro x _; simp
    rw [split, countP_or_disjoint _ _ l (fun x _ ⟨h1, h2⟩ => by simp at h1 h2; subst h1; exact hR.1 h2),
      countP_eq_one a l hl (hsub a (List.mem_cons_self ..)),
      countP_mem l hl R hR.2 (fun r hr => hsub r (List.mem_cons_of_mem a hr))]
    simp; omega


theorem countP_split {α : Type} (f g : α → Bool) :
    ∀ (l : List α), l.countP f = l.countP (fun x => f x && g x) + l.countP (fun x => f x && !g x)
  | [] => rfl
  | a :: l => by
    simp only [List.countP_cons, countP_split f g l]
    cases f a <;> cases g a <;> simp <;> omega

theorem countP_bump {α : Type} (f f' : α → Bool) (a : α) :
    ∀ (l : List α), l.Nodup → a ∈ l → (∀ x ∈ l, x ≠ a → f' x = f x) → f a = false → f' a = true →
      l.countP f' = l.countP f + 1
  | [], _, h, _, _, _ => by simp at h
  | b :: l, hnd, h, hsame, hf, hf' => by
    rw [List.nodup_cons] at hnd
    simp only [List.countP_cons]
    by_cases hb : b = a
    · subst hb
      have : l.countP f' = l.countP f := List.countP_congr (fun x hx => by
        rw [hsame x (List.mem_cons_of_mem b hx) (fun e => hnd.1 (e ▸ hx))])
      simp [hf, hf', this]
    · have ha : a ∈ l := by
        rcases List.mem_cons.mp h with h | h
        · exact absurd h.symm hb
        · exact h
      rw [countP_bump f f' a l hnd.2 ha (fun x hx => hsame x (List.mem_cons_of_mem b hx)) hf hf',
        hsame b (List.mem_cons_self ..) hb]
      omega

/-- How many stones left the board: there once the new stone was placed, gone after the move. -/
def removedStones (size : Nat) (P cells : Array (Option Color)) : Nat :=
  (Score.points size).countP fun x => (stoneAt size P x).isSome && (stoneAt size cells x).isNone

/--
Stones and captures balance: after an accepted move there are as many stones as before, plus
one, minus the number captured, and the mover's capture count rises by exactly that number.
-/
theorem accepted_balance (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') :
    stones b.size b'.cells + removedStones b.size (placed b p) b'.cells = stones b.size b.cells + 1 ∧
    (b.next = .black → b'.capturesBlack = b.capturesBlack + removedStones b.size (placed b p) b'.cells) ∧
    (b.next = .white → b'.capturesWhite = b.capturesWhite + removedStones b.size (placed b p) b'.cells) := by
  obtain ⟨hp, hempty, _, hcells, hcb, hcw⟩ := accepted_play b b' p h
  obtain ⟨R, inv⟩ := captureAdjacent_inv b p hp
  have hb' : ∀ x, InBounds b.size x → stoneAt b.size b'.cells x = if x ∈ R then none else stoneAt b.size (placed b p) x :=
    fun x hx => by rw [hcells]; exact inv.cells x hx
  have hRpts : ∀ r ∈ R, r ∈ Score.points b.size := fun r hr => mem_points_iff.mpr (inv.inBounds r hr)
  -- The new stone is on the board after the move, so it was placed.
  have hPp : (stoneAt b.size (placed b p) p).isSome = true := by
    obtain ⟨_, _, hlib, _⟩ := accepted_play_is_legal b b' p h
    cases hg : group b.size b'.cells p with
    | nil => rw [hg] at hlib; simp [hasLiberty] at hlib
    | cons q _ =>
      have hs := ((mem_group_iff (q := q) hp).mp (by rw [hg]; exact List.mem_cons_self ..)).1
      rw [hb' p hp] at hs
      split at hs
      · simp at hs
      · exact hs
  -- The stones taken off are exactly `R`.
  have hremoved : removedStones b.size (placed b p) b'.cells = R.length := by
    rw [← countP_mem _ (points_nodup b.size) R inv.nodup hRpts]
    apply List.countP_congr
    intro x hx
    have hxb := mem_points_iff.mp hx
    rw [hb' x hxb]
    by_cases hxR : x ∈ R
    · simp [hxR, (inv.dead x hxR).1]
    · cases hs : stoneAt b.size (placed b p) x <;> simp [hxR, hs]
  -- Stones after: the placed board's, less `R`.
  have hafter : stones b.size b'.cells =
      (Score.points b.size).countP (fun x => (stoneAt b.size (placed b p) x).isSome && !decide (x ∈ R)) := by
    apply List.countP_congr
    intro x hx
    rw [hb' x (mem_points_iff.mp hx)]
    by_cases hxR : x ∈ R <;> simp [hxR]
  have hin : (Score.points b.size).countP (fun x => (stoneAt b.size (placed b p) x).isSome && decide (x ∈ R)) = R.length := by
    rw [← countP_mem _ (points_nodup b.size) R inv.nodup hRpts]
    apply List.countP_congr
    intro x _
    by_cases hxR : x ∈ R
    · simp [hxR, (inv.dead x hxR).1]
    · simp [hxR]
  have hsplit := countP_split (fun x => (stoneAt b.size (placed b p) x).isSome) (fun x => decide (x ∈ R)) (Score.points b.size)
  -- Stones on the placed board: the ones before, plus the new stone.
  have hplaced : (Score.points b.size).countP (fun x => (stoneAt b.size (placed b p) x).isSome) = stones b.size b.cells + 1 := by
    apply countP_bump _ _ p _ (points_nodup b.size) (mem_points_iff.mpr hp)
    · intro x hx hxp
      have hne : index b.size p ≠ index b.size x := fun e => hxp (index_inj (mem_points_iff.mp hx) hp e.symm)
      simp only [placed, stoneAt, cell, Array.getElem?_setIfInBounds_ne hne]
    · simp [hempty]
    · exact hPp
  have hcount := inv.count
  refine ⟨by omega, ?_, ?_⟩
  · intro hn; rw [hcb, hremoved, ← hcount]; simp [hn]
  · intro hn; rw [hcw, hremoved, ← hcount]; simp [hn]


/-! ## No group without liberties -/

/-- Every stone's group has a liberty. -/
def AllHaveLiberties (size : Nat) (cells : Array (Option Color)) : Prop :=
  ∀ x, InBounds size x → (stoneAt size cells x).isSome → HasLiberty size cells x

/-- A path through stones of one colour stays a path where those stones stay. -/
theorem _root_.GobanRef.Spec.Connected.mono {size : Nat} {c c' : Array (Option Color)} {x y : Point} {m : Color}
    (h : Connected size c x y) (hx : stoneAt size c x = some m)
    (hsame : ∀ w, InBounds size w → stoneAt size c w = some m → stoneAt size c' w = some m) :
    Connected size c' x y := by
  induction h with
  | refl hb => exact Connected.refl hb
  | step h1 hadj he ih =>
    exact Connected.step ih hadj
      ((hsame _ hadj.inBounds_right (he.trans hx)).trans (hsame _ h1.start_inBounds hx).symm)

theorem placed_ne {b : Board} {p x : Point} (hp : InBounds b.size p) (hx : InBounds b.size x) (hxp : x ≠ p) :
    stoneAt b.size (placed b p) x = stoneAt b.size b.cells x := by
  have hne : index b.size p ≠ index b.size x := fun e => hxp (index_inj hx hp e.symm)
  simp only [placed, stoneAt, cell, Array.getElem?_setIfInBounds_ne hne]

/-- After an accepted move the new stone is on the board. -/
theorem accepted_stone (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') :
    stoneAt b.size b'.cells p = some b.next := by
  obtain ⟨hp, _, _, hcells, _, _⟩ := accepted_play b b' p h
  obtain ⟨R, inv⟩ := captureAdjacent_inv b p hp
  obtain ⟨_, _, hlib, _⟩ := accepted_play_is_legal b b' p h
  have hs : (stoneAt b.size b'.cells p).isSome = true := by
    cases hg : group b.size b'.cells p with
    | nil => rw [hg] at hlib; simp [hasLiberty] at hlib
    | cons q _ => exact ((mem_group_iff (q := q) hp).mp (by rw [hg]; exact List.mem_cons_self ..)).1
  have hb' : stoneAt b.size b'.cells p = if p ∈ R then none else stoneAt b.size (placed b p) p := by
    rw [hcells]; exact inv.cells p hp
  have hP : stoneAt b.size (placed b p) p = some b.next := by
    rw [hb'] at hs
    split at hs
    · simp at hs
    · revert hs
      simp only [placed, stoneAt, cell, Array.getElem?_setIfInBounds_self]
      split <;> simp
  exact accepted_keeps_mover b b' p h p hp hP

/--
If every group had a liberty before an accepted move, every group has one after it: no group
without liberties is left on the board.
-/
theorem accepted_all_have_liberties (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b')
    (hvalid : AllHaveLiberties b.size b.cells) : AllHaveLiberties b'.size b'.cells := by
  obtain ⟨hp, hempty, hsize, hcells, _, _⟩ := accepted_play b b' p h
  obtain ⟨R, inv⟩ := captureAdjacent_inv b p hp
  rw [hsize]
  have hb' : ∀ x, InBounds b.size x → stoneAt b.size b'.cells x = if x ∈ R then none else stoneAt b.size (placed b p) x :=
    fun x hx => by rw [hcells]; exact inv.cells x hx
  have hown := (accepted_play_spec b b' p h).2.2
  have hnew := accepted_stone b b' p h
  intro x hx hstone
  have hxR : x ∉ R := fun hxR => by simp [hb' x hx, hxR] at hstone
  have hPx : stoneAt b.size b'.cells x = stoneAt b.size (placed b p) x := by simp [hb' x hx, hxR]
  -- The new stone's group has a liberty.
  by_cases hconn : Connected b.size b'.cells p x
  · exact hown.of_connected hconn
  have hxp : x ≠ p := fun e => hconn (by rw [e]; exact Connected.refl hp)
  have hbx := placed_ne hp hx hxp
  obtain ⟨c, hc⟩ : ∃ c, stoneAt b.size b'.cells x = some c := Option.isSome_iff_exists.mp hstone
  have hxb : stoneAt b.size b.cells x = some c := by rw [← hbx, ← hPx, hc]
  -- Stones from before, other than on the new stone's point, are where they were on the placed board.
  have hP_of_b : ∀ w, InBounds b.size w → ∀ m, stoneAt b.size b.cells w = some m →
      stoneAt b.size (placed b p) w = some m := by
    intro w hw m hm
    have hwp : w ≠ p := fun e => by rw [e, hempty] at hm; cases hm
    rw [placed_ne hp hw hwp, hm]
  by_cases hmover : c = b.next
  · -- One of the mover's other groups: its liberty from before is still empty, or was where
    -- the new stone went, which would join it to the new stone.
    subst hmover
    obtain ⟨y, z, hy, hadj, hz⟩ := hvalid x hx (by rw [hxb]; rfl)
    have hy' : Connected b.size b'.cells x y :=
      hy.mono hxb (fun w hw hm => accepted_keeps_mover b b' p h w hw (hP_of_b w hw _ hm))
    refine ⟨y, z, hy', hadj, ?_⟩
    by_cases hzp : z = p
    · exfalso
      have hadj' : Adjacent b.size y p := hzp ▸ hadj
      exact hconn (Connected.step hy' hadj' (hnew.trans hc.symm)).symm
    · have hzb := hadj.inBounds_right
      have hzP : stoneAt b.size (placed b p) z = none := by rw [placed_ne hp hzb hzp, hz]
      have hzR : z ∉ R := fun hzR => by rw [(inv.dead z hzR).1] at hzP; cases hzP
      simp [hb' z hzb, hzR, hzP]
  · -- An opponent group the move didn't capture.
    have henemy : c = b.next.other := by
      cases hc' : c <;> cases hn : b.next <;> simp_all [Color.other]
    subst henemy
    have hPxs : stoneAt b.size (placed b p) x = some b.next.other := by rw [← hPx, hc]
    by_cases hlib : HasLiberty b.size (placed b p) x
    · have := (hasLiberty_same inv hxR hPxs).mpr hlib
      rw [← hcells] at this
      exact this
    · -- It had a liberty before; if that liberty isn't empty now, it was the new stone's point,
      -- and then the move captured the group.
      exfalso
      obtain ⟨y, z, hy, hadj, hz⟩ := hvalid x hx (by rw [hxb]; rfl)
      have hyP : Connected b.size (placed b p) x y := hy.mono hxb (fun w hw hm => hP_of_b w hw _ hm)
      by_cases hzp : z = p
      · have hadj' : Adjacent b.size y p := hzp ▸ hadj
        have hys : stoneAt b.size (placed b p) y = some b.next.other := hyP.stoneAt_eq.trans hPxs
        have hcap : Captured b.size (placed b p) p b.next.other x :=
          ⟨y, hadj'.symm, hys, fun hl => hlib (hl.of_connected hyP.symm), hyP.symm⟩
        exact hxR ((mem_R_iff hp inv x).mpr hcap)
      · have hzP : stoneAt b.size (placed b p) z = none := by rw [placed_ne hp hadj.inBounds_right hzp, hz]
        exact hlib ⟨y, z, hyP, hadj, hzP⟩

/-- The boards play can reach from an empty board, through accepted placements and passes. -/
inductive Reachable (size : Nat) : Board → Prop
  | start : Reachable size (initial size)
  | step {b b' : Board} {a : Action} : Reachable size b → apply b a = .accepted b' → Reachable size b'

theorem reachable_size {size : Nat} {b : Board} (h : Reachable size b) : b.size = size := by
  induction h with
  | start => rfl
  | @step b b' a _ ha ih =>
    cases a with
    | pass => simp only [apply] at ha; cases ha; exact ih
    | play p => rw [← ih]; exact (accepted_play b b' p ha).2.2.1

/-- On every board play reaches from an empty board, every group has a liberty. -/
theorem reachable_all_have_liberties {size : Nat} {b : Board} (h : Reachable size b) :
    AllHaveLiberties b.size b.cells := by
  induction h with
  | start =>
    intro x _ hs
    simp only [initial, stoneAt, cell, Array.getElem?_replicate] at hs
    split at hs <;> simp at hs
  | @step b b' a _ ha ih =>
    cases a with
    | pass => simp only [apply] at ha; cases ha; exact ih
    | play p => exact accepted_all_have_liberties b b' p ha ih

end GobanRef.Capture

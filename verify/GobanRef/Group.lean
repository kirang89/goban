import GobanRef
import GobanRef.Spec

/-!
# The group search agrees with the declarative rules

The main results:

* `mem_group_iff`: a point is in `group size cells p` exactly when `p` holds a
  stone and the point is `Connected` to `p`. This includes showing that the
  search's fuel, `1 + 4 * size²`, always suffices.
* `group_nodup`: the search lists each point once.
* `hasLiberty_group_iff`: `hasLiberty` on a group is exactly `HasLiberty`.
* `accepted_play_spec`: an accepted placement satisfies the declarative rules
  for bounds, emptiness and liberties.
-/

namespace GobanRef.Group

open GobanRef Spec

theorem samePoint_eq_true {a b : Point} : samePoint a b = true ↔ a = b := by
  cases a; cases b
  simp [samePoint, Point.mk.injEq]

theorem mem_neighbours {size : Nat} {p q : Point} (hp : InBounds size p) :
    q ∈ neighbours size p ↔ Adjacent size p q := by
  obtain ⟨px, py⟩ := p
  obtain ⟨qx, qy⟩ := q
  simp only [InBounds] at hp
  simp only [neighbours, Adjacent, InBounds, List.mem_append]
  by_cases h1 : px > 0 <;> by_cases h2 : px + 1 < size <;> by_cases h3 : py > 0 <;>
    by_cases h4 : py + 1 < size <;>
    simp [h1, h2, h3, h4, Point.mk.injEq] <;> omega

theorem length_neighbours_le (size : Nat) (p : Point) : (neighbours size p).length ≤ 4 := by
  simp only [neighbours, List.length_append]
  split <;> split <;> split <;> split <;> simp

theorem _root_.GobanRef.Spec.Adjacent.inBounds_right {size : Nat} {p q : Point} (h : Adjacent size p q) :
    InBounds size q := h.2.1

theorem _root_.GobanRef.Spec.Adjacent.inBounds_left {size : Nat} {p q : Point} (h : Adjacent size p q) :
    InBounds size p := h.1

theorem index_lt {size : Nat} {p : Point} (hp : InBounds size p) : index size p < size * size := by
  obtain ⟨hx, hy⟩ := hp
  simp only [index]
  have : p.y * size + size ≤ size * size := by
    have := Nat.mul_le_mul_right size (Nat.succ_le_of_lt hy)
    rw [Nat.succ_mul] at this
    rw [Nat.mul_comm size size]
    exact this
  omega

theorem index_inj {size : Nat} {p q : Point} (hp : InBounds size p) (hq : InBounds size q)
    (h : index size p = index size q) : p = q := by
  obtain ⟨px, py⟩ := p
  obtain ⟨qx, qy⟩ := q
  simp only [InBounds] at hp hq
  simp only [index] at h
  have hpos : size > 0 := by omega
  have hy : py = qy := by
    have e1 := Nat.mul_add_div hpos py px
    have e2 := Nat.mul_add_div hpos qy qx
    rw [Nat.div_eq_of_lt hp.1] at e1
    rw [Nat.div_eq_of_lt hq.1] at e2
    rw [Nat.mul_comm size py] at e1
    rw [Nat.mul_comm size qy] at e2
    rw [h] at e1
    omega
  subst hy
  simp only [Point.mk.injEq, and_true]
  omega

/-- A list of distinct numbers below `n` has at most `n` entries. -/
theorem length_le_of_nodup_of_lt : ∀ (n : Nat) (l : List Nat), l.Nodup → (∀ x ∈ l, x < n) → l.length ≤ n
  | 0, [], _, _ => Nat.le_refl 0
  | 0, x :: _, _, h => absurd (h x (List.mem_cons_self ..)) (Nat.not_lt_zero x)
  | n + 1, l, hnd, hlt => by
    by_cases hm : n ∈ l
    · obtain ⟨s, t, rfl⟩ := List.append_of_mem hm
      have hnd' : (s ++ t).Nodup := by
        apply List.Nodup.sublist _ hnd
        exact List.Sublist.append (List.Sublist.refl s) (List.sublist_cons_self n t)
      have hnot : n ∉ s ++ t := by
        intro hin
        simp only [List.Nodup, List.pairwise_append, List.pairwise_cons] at hnd
        rcases List.mem_append.mp hin with hs | ht
        · exact hnd.2.2 n hs n (List.mem_cons_self ..) rfl
        · exact hnd.2.1.1 n ht rfl
      have ih := length_le_of_nodup_of_lt n (s ++ t) hnd' (by
        intro x hx
        have : x < n + 1 := hlt x (by
          rcases List.mem_append.mp hx with h | h
          · exact List.mem_append.mpr (Or.inl h)
          · exact List.mem_append.mpr (Or.inr (List.mem_cons_of_mem n h)))
        have : x ≠ n := fun e => hnot (e ▸ hx)
        omega)
      simp only [List.length_append, List.length_cons] at ih ⊢
      omega
    · have ih := length_le_of_nodup_of_lt n l hnd (by
        intro x hx
        have : x < n + 1 := hlt x hx
        have : x ≠ n := fun e => hm (e ▸ hx)
        omega)
      omega

/-- Distinct points on the board number at most `size * size`. -/
theorem length_le_of_nodup_inBounds {size : Nat} :
    ∀ (l : List Point), l.Nodup → (∀ p ∈ l, InBounds size p) → l.length ≤ size * size := by
  intro l hnd hin
  have hmap : (l.map (index size)).Nodup := by
    induction l with
    | nil => exact List.nodup_nil
    | cons a t ih =>
      rw [List.nodup_cons] at hnd
      simp only [List.map_cons, List.nodup_cons, List.mem_map]
      refine ⟨?_, ih hnd.2 (fun p hp => hin p (List.mem_cons_of_mem a hp))⟩
      rintro ⟨b, hb, he⟩
      have := index_inj (hin b (List.mem_cons_of_mem a hb)) (hin a (List.mem_cons_self ..)) he
      exact hnd.1 (this ▸ hb)
  have := length_le_of_nodup_of_lt (size * size) (l.map (index size)) hmap (by
    intro x hx
    obtain ⟨p, hp, rfl⟩ := List.mem_map.mp hx
    exact index_lt (hin p hp))
  simpa using this

theorem _root_.GobanRef.Spec.Connected.inBounds {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (h : Connected size cells p q) : InBounds size q := by
  cases h with
  | refl hp => exact hp
  | step _ hadj _ => exact hadj.inBounds_right

theorem _root_.GobanRef.Spec.Connected.stoneAt_eq {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (h : Connected size cells p q) : stoneAt size cells q = stoneAt size cells p := by
  cases h with
  | refl _ => rfl
  | step _ _ he => exact he

/-- What holds before every step of the search from `p`, given the remaining fuel,
the points still to visit and the points already found. -/
structure Inv (size : Nat) (cells : Array (Option Color)) (p : Point)
    (fuel : Nat) (todo seen : List Point) : Prop where
  sound : ∀ s ∈ seen, Connected size cells p s
  todo_inBounds : ∀ t ∈ todo, InBounds size t
  todo_reached : ∀ t ∈ todo, t = p ∨ ∃ s ∈ seen, Adjacent size s t
  nodup : seen.Nodup
  /-- Every same-coloured neighbour of a found point is found or queued. -/
  closed : ∀ s ∈ seen, ∀ t, Adjacent size s t →
    stoneAt size cells t = stoneAt size cells p → t ∈ seen ∨ t ∈ todo
  start : p ∈ seen ∨ p ∈ todo
  /-- Each queued point costs one step, and each point not yet found may queue four more. -/
  enough_fuel : todo.length + 4 * (size * size - seen.length) ≤ fuel

/-- Once nothing is queued, the found points are exactly the connected points. -/
theorem Inv.finish {size : Nat} {cells : Array (Option Color)} {p : Point} {fuel : Nat}
    {seen : List Point} (inv : Inv size cells p fuel [] seen) :
    (∀ q, q ∈ seen ↔ Connected size cells p q) ∧ seen.Nodup := by
  refine ⟨fun q => ⟨inv.sound q, fun hq => ?_⟩, inv.nodup⟩
  induction hq with
  | refl _ =>
    rcases inv.start with h | h
    · exact h
    · simp at h
  | step _ hadj he ih =>
    rcases inv.closed _ ih _ hadj he with h | h
    · exact h
    · simp at h

theorem go_spec {size : Nat} {cells : Array (Option Color)} {p : Point} :
    ∀ (fuel : Nat) (todo seen : List Point), Inv size cells p fuel todo seen →
      (∀ q, q ∈ group.go size cells (cell cells (index size p)) fuel todo seen ↔
        Connected size cells p q) ∧
      (group.go size cells (cell cells (index size p)) fuel todo seen).Nodup := by
  intro fuel
  induction fuel with
  | zero =>
    intro todo seen inv
    have : todo = [] := List.eq_nil_of_length_eq_zero (by have := inv.enough_fuel; omega)
    subst this
    rw [group.go.eq_def]
    exact inv.finish
  | succ fuel ih =>
    intro todo seen inv
    cases todo with
    | nil =>
      rw [group.go.eq_def]
      exact inv.finish
    | cons t rest =>
      rw [group.go.eq_def]
      simp only
      have ht : InBounds size t := inv.todo_inBounds t (List.mem_cons_self ..)
      split
      · -- `t` was already found or holds something else: drop it.
        rename_i hskip
        simp only [Bool.or_eq_true, List.any_eq_true, samePoint_eq_true, bne_iff_ne, ne_eq] at hskip
        have hskip' : t ∈ seen ∨ stoneAt size cells t ≠ stoneAt size cells p := by
          rcases hskip with ⟨x, hx, rfl⟩ | h
          · exact Or.inl hx
          · exact Or.inr h
        apply ih
        refine ⟨inv.sound, fun x hx => inv.todo_inBounds x (List.mem_cons_of_mem t hx),
          fun x hx => inv.todo_reached x (List.mem_cons_of_mem t hx), inv.nodup, ?_, ?_, ?_⟩
        · intro s hs x hadj he
          rcases inv.closed s hs x hadj he with h | h
          · exact Or.inl h
          · rcases List.mem_cons.mp h with rfl | h
            · rcases hskip' with h' | h'
              · exact Or.inl h'
              · exact absurd he h'
            · exact Or.inr h
        · rcases inv.start with h | h
          · exact Or.inl h
          · rcases List.mem_cons.mp h with rfl | h
            · rcases hskip' with h' | h'
              · exact Or.inl h'
              · exact absurd rfl h'
            · exact Or.inr h
        · have := inv.enough_fuel
          simp only [List.length_cons] at this
          omega
      · -- `t` is new and holds the same thing as `p`: find it and queue its neighbours.
        rename_i hnew
        simp only [Bool.or_eq_true, List.any_eq_true, samePoint_eq_true, bne_iff_ne, ne_eq,
          not_or, not_exists, not_and, Decidable.not_not] at hnew
        have hnotin : t ∉ seen := fun h => hnew.1 t h rfl
        have hsame : stoneAt size cells t = stoneAt size cells p := hnew.2
        have hconn : Connected size cells p t := by
          rcases inv.todo_reached t (List.mem_cons_self ..) with rfl | ⟨s, hs, hadj⟩
          · exact Connected.refl ht
          · exact Connected.step (inv.sound s hs) hadj hsame
        have hbound : seen.length + 1 ≤ size * size := by
          have := length_le_of_nodup_inBounds (size := size) (t :: seen)
            (List.nodup_cons.mpr ⟨hnotin, inv.nodup⟩) (by
              intro x hx
              rcases List.mem_cons.mp hx with rfl | hx
              · exact ht
              · exact (inv.sound x hx).inBounds)
          simpa using this
        apply ih
        refine ⟨?_, ?_, ?_, List.nodup_cons.mpr ⟨hnotin, inv.nodup⟩, ?_, ?_, ?_⟩
        · intro s hs
          rcases List.mem_cons.mp hs with rfl | hs
          · exact hconn
          · exact inv.sound s hs
        · intro x hx
          rcases List.mem_append.mp hx with hx | hx
          · exact ((mem_neighbours ht).mp hx).inBounds_right
          · exact inv.todo_inBounds x (List.mem_cons_of_mem t hx)
        · intro x hx
          rcases List.mem_append.mp hx with hx | hx
          · exact Or.inr ⟨t, List.mem_cons_self .., (mem_neighbours ht).mp hx⟩
          · rcases inv.todo_reached x (List.mem_cons_of_mem t hx) with h | ⟨s, hs, hadj⟩
            · exact Or.inl h
            · exact Or.inr ⟨s, List.mem_cons_of_mem t hs, hadj⟩
        · intro s hs x hadj he
          rcases List.mem_cons.mp hs with rfl | hs
          · exact Or.inr (List.mem_append.mpr (Or.inl ((mem_neighbours ht).mpr hadj)))
          · rcases inv.closed s hs x hadj he with h | h
            · exact Or.inl (List.mem_cons_of_mem t h)
            · rcases List.mem_cons.mp h with rfl | h
              · exact Or.inl (List.mem_cons_self ..)
              · exact Or.inr (List.mem_append.mpr (Or.inr h))
        · rcases inv.start with h | h
          · exact Or.inl (List.mem_cons_of_mem t h)
          · rcases List.mem_cons.mp h with rfl | h
            · exact Or.inl (List.mem_cons_self ..)
            · exact Or.inr (List.mem_append.mpr (Or.inr h))
        · have := inv.enough_fuel
          have := length_neighbours_le size t
          simp only [List.length_cons, List.length_append] at *
          omega

theorem inv_initial {size : Nat} {cells : Array (Option Color)} {p : Point} (hp : InBounds size p) :
    Inv size cells p (1 + 4 * (size * size)) [p] [] := by
  refine ⟨?_, ?_, ?_, List.nodup_nil, ?_, ?_, ?_⟩
  · intro s hs; simp at hs
  · intro t ht; simp at ht; exact ht ▸ hp
  · intro t ht; simp at ht; exact Or.inl ht
  · intro s hs; simp at hs
  · exact Or.inr (List.mem_cons_self ..)
  · simp

/-- `group` returns exactly the points connected to `p`, or nothing if `p` is empty. -/
theorem mem_group_iff {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (hp : InBounds size p) :
    q ∈ group size cells p ↔ (stoneAt size cells p).isSome ∧ Connected size cells p q := by
  simp only [group]
  by_cases h : (cell cells (index size p)).isNone
  · simp only [h, if_true]
    simp only [stoneAt]
    simp only [Option.isNone_iff_eq_none] at h
    simp [h]
  · simp only [h, if_false, Bool.false_eq_true]
    have hs : (stoneAt size cells p).isSome := by
      simp only [stoneAt]
      cases hc : cell cells (index size p) <;> simp_all
    simp only [hs, true_and]
    exact (go_spec _ _ _ (inv_initial hp)).1 q

/-- `group` lists each point at most once. -/
theorem group_nodup (size : Nat) (cells : Array (Option Color)) {p : Point} (hp : InBounds size p) :
    (group size cells p).Nodup := by
  simp only [group]
  split
  · exact List.nodup_nil
  · exact (go_spec _ _ _ (inv_initial hp)).2

/-- On a stone's group, `hasLiberty` is exactly the declarative `HasLiberty`. -/
theorem hasLiberty_group_iff {size : Nat} {cells : Array (Option Color)} {p : Point}
    (hp : InBounds size p) (hs : (stoneAt size cells p).isSome) :
    hasLiberty size cells (group size cells p) = true ↔ HasLiberty size cells p := by
  simp only [hasLiberty, List.any_eq_true, beq_iff_eq]
  constructor
  · rintro ⟨q, hq, r, hr, he⟩
    have hconn := ((mem_group_iff hp).mp hq).2
    exact ⟨q, r, hconn, (mem_neighbours hconn.inBounds).mp hr, he⟩
  · rintro ⟨q, r, hconn, hadj, he⟩
    exact ⟨q, (mem_group_iff hp).mpr ⟨hs, hconn⟩, r, (mem_neighbours hconn.inBounds).mpr hadj, he⟩

/--
An accepted placement, stated against the declarative rules: the point is on
the board and was empty, and afterwards the new stone's group (as `Connected`
defines it) has a liberty.
-/
theorem accepted_play_spec (b b' : Board) (p : Point) (h : apply b (.play p) = .accepted b') :
    InBounds b.size p ∧ stoneAt b.size b.cells p = none ∧ HasLiberty b.size b'.cells p := by
  obtain ⟨hin, hempty, hlib, _⟩ := accepted_play_is_legal b b' p h
  have hp : InBounds b.size p := by
    simp only [inBounds, Bool.and_eq_true, decide_eq_true_eq] at hin
    exact hin
  have hsize : b'.size = b.size := by
    simp only [apply, applyPlay] at h
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    split at h <;> try contradiction
    cases h
    rfl
  refine ⟨hp, ?_, ?_⟩
  · simp only [stoneAt]
    cases hc : cell b.cells (index b.size p) <;> simp_all
  · -- `hasLiberty` is false on an empty list, so the group is not empty and `p` holds a stone.
    have hs : (stoneAt b.size b'.cells p).isSome := by
      cases hg : group b.size b'.cells p with
      | nil => rw [hg] at hlib; simp [hasLiberty] at hlib
      | cons q _ =>
        have := (mem_group_iff (q := q) hp).mp (by rw [hg]; exact List.mem_cons_self ..)
        exact this.1
    exact (hasLiberty_group_iff hp hs).mp hlib

end GobanRef.Group

Feature: Panic on my phone or tablet

  @screen @9w/key-above-tabs
  Scenario: The panic key is on every page of the web deck, and a slip does nothing
    Given my web deck is open
    When I open each of its pages
    Then a wide red "Hold for panic" key is above the tabs on each one
    When I press "Hold for panic"
    Then I am told "Hold for a second to set it off"
    And panic is off
    When I start holding "Hold for panic"
    And the hold is broken off by "my finger sliding off it"
    Then I am told "Hold for a second to set it off"
    And panic is off
    When I start holding "Hold for panic"
    Then "Hold for panic" says "Keep holding…"
    When the hold is broken off by "a second finger, with the first still down"
    Then the page doesn't say "Hold for a second to set it off"
    And the page says "Hold for panic"
    And panic is off

  @screen @panic/deck-buzzes-once
  Scenario: The phone buzzes once, and says when panic was undone
    Given my web deck is open
    And my phone can buzz
    And it is "21:04"
    When I hold "Hold for panic" for 1 second
    Then panic is on
    And my phone buzzes 1 time
    When I let go of "Hold for panic"
    Then panic is on
    When Kettle_Kat follows me
    Then the page says "1 held"
    When I press "Undo"
    Then my phone shows what panic did: "Undone. Back as it was at 21:04."
    When 11 seconds pass
    Then my phone shows nothing of panic but its key

  @screen @9w/steps-on-tablet
  Scenario Outline: My phone and my tablet list what panic did
    Given my web deck is open on my <device>
    And my panic button switches to the scene "BRB"
    And 4 of panic's steps are switched on
    When I set off panic
    Then the page says 'All 4 steps done. Viewers see "BRB".'
    And the page has all of these:
      | step           |
      | Alerts stopped |
      | Overlay hidden |
      | Music muted    |

    Examples:
      | device |
      | phone  |
      | tablet |

  @screen @9w/out-of-reach
  Scenario: The phone can't reach ShowSteward
    Given my web deck is open
    When I turn off the web deck
    Then "Hold for panic" says "Can't reach ShowSteward"
    When 5 seconds pass
    Then the whole screen says "Can't reach ShowSteward"
    When I turn on the web deck
    And 10 seconds pass
    Then the page says "Hold for panic"
    When I set off panic
    And I turn off the web deck
    Then the page says "This may have changed. The deck can't reach ShowSteward."

  @core @panic/deck-key-switched-off
  Scenario: One phone can lose its panic key
    Given my phone is paired
    And my tablet is paired
    When I turn off "Panic key" for my phone
    Then my phone has no panic key
    And my tablet has a panic key
    When I set off panic from "my phone"
    Then panic is off
    When I set off panic from "my tablet"
    And I undo panic from "my phone"
    Then panic is on

  @screen @panic/open-deck-loses-its-key
  Scenario: An open deck loses its panic key at once
    Given my web deck is open
    When I turn off "Panic key" for my phone
    Then the page has no "Hold for panic"

  @screen @9q/panic-key-on-decks
  Scenario: The Decks page says which device has no key, and my own layout can have one
    Given my phone is paired
    When I open the Decks page
    And I press "Rename" on "iPhone · Safari"
    Then "Panic key" is on
    When I turn off "Panic key"
    And I press "Save"
    Then "iPhone · Safari" says "no panic key"
    When I press "Edit deck layout"
    Then the first group is "Panic button"
    When I choose "Set off the panic button"
    Then the new key says "Hold it for 1 second"

  @by-hand @to-build @panic/real-phone-hold
  Scenario: Holding the key on a real phone
    Given my own phone shows the web deck
    When I hold the panic key for 1 second
    Then no menu opens and no words are selected
    And an Android phone buzzes once, and an iPhone doesn't

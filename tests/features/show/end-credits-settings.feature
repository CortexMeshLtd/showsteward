Feature: Setting up the end credits

  @screen @59/add-end-credits @show/one-end-credits-in-a-layout
  Scenario: End credits go over the whole canvas, once in a layout
    Given I am editing the layout "Chat"
    When I open "Add widget"
    Then the page says "End credits for your Ending scene"
    When I choose "End credits"
    Then I am told "End credits added across the whole canvas. They roll when this layout comes on stream."
    And the widget "End credits" is as big as the canvas
    When I open "Add widget"
    Then I can't press "End credits"

  @screen @59/credits-page-groups @show/credit-groups-by-keyboard
  Scenario: Eight groups, and the keyboard reaches each one
    Given my layout "Ending" has end credits
    When I open "End credits"
    Then the list "Who is in it, in this order" has:
      | group                 | is  |
      | New followers         | on  |
      | Subscribers           | on  |
      | Gifted subs           | on  |
      | Donations and bits    | on  |
      | Raids                 | on  |
      | Looking after chat    | on  |
      | Music tonight         | off |
      | Everybody who chatted | off |
    And the key "Tab" goes through, in this order:
      | button                      |
      | the handle of New followers |
      | the switch of New followers |
      | the handle of Subscribers   |

  @screen @59/move-credit-groups @show/groups-moved-by-key-and-by-hand @show/moved-group-is-read-out
  Scenario: A group moves by the keys and by hand, in the preview too, and stays there
    Given my layout "Ending" has end credits
    And "End credits" is open
    When I go to "the handle of Raids" with the keyboard
    And I press the key "Up"
    And I press the key "Up"
    Then a screen reader hears "Raids moved to place 3 of 8."
    And the keyboard is on "the handle of Raids"
    When I press the key "Down"
    Then "Raids" is the 4th of the list, and of the preview
    When I drag "Raids" above "New followers"
    And I go to another page and come back
    Then "Raids" is the 1st of the list, and of the preview

  @screen @59/credits-text-speed-loop @show/credits-from-the-top @show/preview-uses-made-up-names
  Scenario: The preview has made-up names and follows each change
    Given my layout "Ending" has end credits
    When I open "End credits"
    Then the preview says that its names are made up, and has no amount of money or bits
    When I type "You were all great" in "First line"
    And I type "Good night!" in "Last card"
    And I set "How fast" to "30 seconds"
    And I turn on "Go round again"
    And I press "Look closer"
    Then the preview rolls from "You were all great", and has "Good night!" after 30 seconds
    When 10 seconds pass
    Then the preview rolls again from "You were all great"
    When I press "From the top"
    Then the preview rolls again from "You were all great"

  @screen @show/how-long-by-itself-is
  Scenario Outline: By itself gives every name time to be read
    Given "How fast" is set to "By itself"
    When the credits have <names>
    Then they take <time>

    Examples:
      | names       | time       |
      | no names    | 20 seconds |
      | 13 names    | 50 seconds |
      | 1,000 names | 10 minutes |

  @screen @show/switch-a-credits-group @show/still-preview
  Scenario: Music tonight adds songs and time, and with animations switched off in Windows the preview stands still
    Given animation effects are switched off in Windows
    And my layout "Ending" has end credits
    When I open "End credits"
    Then the page says "By itself is 45 seconds for this many names"
    When I turn on "Music tonight"
    Then its songs are in the preview
    And "By itself" is longer than 45 seconds
    When I press "Look closer"
    Then it shows a screenful at a time from the top, and then the last card
    And nothing in it rolls

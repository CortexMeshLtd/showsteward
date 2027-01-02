Feature: Choosing what is on my deck

  @screen @decks/open-the-deck-layout @decks/put-an-action-on-a-place @decks/tablet-is-six-across @decks/buttons-across @decks/removing-a-deck-page
  Scenario: Putting an action on the phone, looking at the tablet, and changing my mind about removing a page
    Given I am on the Decks page
    When I press "Edit deck layout"
    Then the page says:
      | words                         |
      | Studio · Decks · Layout       |
      | Polls, predictions and shield |
    And "Phone" is chosen
    And I can choose these for "Buttons across":
      | choice |
      | 2      |
      | 3      |
      | 4      |
    When I press "Remove page" on "Mod"
    Then I am asked 'Remove the "Mod" page?'
    When I answer "Cancel"
    Then the "phone" layout has "Mod", with its buttons
    When I put "Shield mode on or off" on an empty place
    And I set "Label" to "Shield up"
    Then the "phone" layout has "Shield up"
    And its settings are straight under "Buttons across"
    When I choose "Tablet"
    Then the preview is 6 buttons across
    And the "tablet" layout has no "Shield up"
    And the page says "Tablets keep their own layout."
    And I can choose these for "Buttons across":
      | choice |
      | 4      |
      | 5      |
      | 6      |

  @screen @74/overlay-key-choices @decks/choices-of-a-widget-button @decks/what-a-widget-button-says-it-does @decks/whole-overlay-button-choices
  Scenario: The overlay's buttons, what they let me choose, and what they say they do
    Given I have the layout "Main", with:
      | widget | Text    |
      | Chat   |         |
      | Text   | Socials |
    And I have the layout "Be right back", with:
      | widget |
      | Chat   |
    And the Studio is 1920 by 1080
    When I open the Deck layout page
    Then the list "Overlay" has:
      | action                         |
      | Hide or show the whole overlay |
      | Chat                           |
      | Effects                        |
      | Text: Socials                  |
      | Game layout                    |
    When I put "Chat" on an empty place
    Then these say:
      | what       | says                                 |
      | In         | Every layout that has it             |
      | Each press | Switches it: shows it, then hides it |
      | Then       | It stays as it is left               |
      | Does       | Show or hide "Chat"                  |
    And I can choose these for "In":
      | choice                   |
      | Every layout that has it |
      | Only Main                |
      | Only Be right back       |
    When I choose "Hides it" for "Each press"
    And I choose "Puts it back after 30 seconds" for "Then"
    Then "Does" says 'Hide "Chat", then put it back after 30 seconds'
    When I choose "Shows it" for "Each press"
    Then "Does" says 'Show "Chat", then put it back after 30 seconds'
    When I put "Hide or show the whole overlay" on an empty place
    Then "Each press" is in view
    And "Then" is in view
    And the page has no "In"

  @screen @decks/leaving-right-after-a-change @decks/leaving-with-a-button-half-done
  Scenario: Leaving straight after two changes, and leaving with a button that isn't finished
    Given I am on the Deck layout page
    When I change the Label of "Shield mode on or off" to "Shield up" on the "phone" layout
    And I change the Label of "Shield mode on or off" to "Shield" on the "tablet" layout
    And I press "Back"
    Then I am not asked anything
    When I open the Deck layout page
    Then the "phone" layout has "Shield up"
    And the "tablet" layout has "Shield"
    When I put "Start a saved poll" on an empty place
    And I press "Back"
    Then I am asked "Your changes to the phone layout aren't saved"
    And the page says "This button has no poll saved in it yet."
    When I answer "Keep editing"
    Then the "phone" layout has "Start a saved poll"
    When I press "Back"
    And I answer "Leave anyway"
    Then the "phone" layout has no "Start a saved poll"
    And the "phone" layout has "Shield up"

  @core @decks/tablet-has-its-own-layout @decks/buttons-that-cost-always-ask @decks/layout-back-to-the-start
  Scenario: The phone and the tablet keep their own layouts, and an ad's button always asks
    Given I have just installed ShowSteward
    When I change the Label of "Shield mode on or off" to "Shield up" on the "phone" layout
    Then the "phone" layout has "Shield up"
    And the "tablet" layout has "Shield mode on or off"
    When I change the Label of "Shield mode on or off" to "Shield" on the "tablet" layout
    And I put the "phone" layout back to the starting set
    Then the "phone" layout is as it was when ShowSteward was new
    And the "tablet" layout has "Shield"
    When I turn off "Ask before running" for "Run ad 90s"
    Then I am told "It always asks before it runs."
    And "Ask before running" is on for "Run ad 90s"

  @screen @9n/portrait-layout-editor @decks/layout-editor-sizes
  Scenario: The deck layout upright, small and wide
    Given my phone's deck has more pages than fit side by side
    And the Studio is 1080 by 1920
    When I open the Deck layout page
    And I press a button in the preview
    Then its settings are straight under "Buttons across"
    And its settings are in view
    And the list of actions is on the left, and scrolls by itself
    When the Studio is 720 by 512
    Then nothing scrolls sideways
    And the page tabs have arrows
    When the Studio is 1920 by 1080
    Then the actions, the preview and the settings are three columns, the last at the right edge

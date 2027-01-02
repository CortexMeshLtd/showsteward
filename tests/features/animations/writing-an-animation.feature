Feature: Writing an animation in HTML

  Background:
    Given I have the animation "My text pop", with:
      | what  | is              |
      | Words | Welcome, {user} |

  @screen @17/type-and-see @17/typing-is-kept @17/undo-changes
  Scenario: What I type shows beside it, and is kept until I save or undo it
    Given I have the animation "My text pop" open
    When I type "{user} is here" in "HTML"
    Then the preview shows "mossy_owl is here"
    And the page says "The stream keeps the last version until you save"
    When I go to another page and come back
    Then my changes are still on the page
    And the page says "The stream keeps the last version until you save"
    And I am not asked anything
    When I press "Undo changes"
    Then I am asked "Undo your changes?"
    When I press the key "Esc"
    Then my changes are still on the page
    When I press "Undo changes"
    And I answer "Undo changes"
    Then the preview shows "Welcome, mossy_owl"
    And the page says "Everything is saved"

  @core @17/save-puts-on-stream
  Scenario: My stream keeps the one I saved until I save again
    Given "!pop" plays the animation "My text pop"
    When I type "Hello, {user}" in the animation "My text pop"
    And Kettle_Kat says "!pop" in chat
    Then viewers see "Welcome, Kettle_Kat"
    When ShowSteward restarts
    Then the animation "My text pop" has "Hello, {user}" typed and not saved
    When I type "<script></script>" in the animation "My text pop"
    And ShowSteward restarts
    Then the animation "My text pop" has "<script></script>" typed and not saved
    When I save the animation "My text pop" with "Hello, {user}"
    And Kettle_Kat says "!pop" in chat
    Then viewers see "Hello, Kettle_Kat"

  @screen @animations/two-ways-to-save
  Scenario Outline: Two ways to save
    Given <what plays it>
    And I have the animation "My text pop" open
    When I type "Hello, {user}" in "HTML"
    And <I save>
    Then I am told "Saved"
    And I am told "<words>"
    And the page says "Everything is saved"

    Examples:
      | what plays it                             | I save                     | words                                            |
      | "!pop" plays the animation "My text pop"  | I press "Save"             | It's on your stream from the next time it plays. |
      | "!pop" plays the animation "My text pop"  | I press the key "Ctrl + S" | It's on your stream from the next time it plays. |
      | nothing plays the animation "My text pop" | I press "Save"             | Nothing plays it yet.                            |

  @screen @mac @animations/command-s-on-a-mac
  Scenario: Command and S save on a Mac
    Given ShowSteward is on a Mac
    And I have the animation "My text pop" open
    When I type "Hello, {user}" in "HTML"
    And I press the key "Command + S"
    Then I am told "Saved"
    And the page says "Everything is saved"

  @screen @animations/no-room-while-typing
  Scenario: What I typed is stored by itself as soon as it can be
    Given I have the animation "My text pop" open
    And my disk is full
    When I type "Hello, {user}" in "HTML"
    And 1 second passes
    Then the page says "What you typed isn't stored yet."
    When my disk has room again
    And 5 seconds pass
    Then the page doesn't say "What you typed isn't stored yet."
    When I go to another page and come back
    Then my changes are still on the page

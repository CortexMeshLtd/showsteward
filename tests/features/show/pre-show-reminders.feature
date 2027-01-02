Feature: My own reminders before a stream

  @core @53/reminders-ticked @show/unticked-reminder-does-not-stop-start
  Scenario: Reminders stay ticked, and never stop me from being ready or starting the show
    Given everything the pre-show check looks at is fine
    And I have the show "Friday"
    And my reminders are:
      | reminder        | ticked |
      | Feed the cat    | yes    |
      | Fill the kettle | no     |
    When I run the pre-show check
    Then the pre-show check says "You are ready"
    When ShowSteward restarts
    Then my reminders are:
      | reminder        | ticked |
      | Feed the cat    | yes    |
      | Fill the kettle | no     |
    When I press "Start show"
    Then Activity says 'The show "Friday" started.'
    And I am not asked anything

  @core @show/dashboard-has-my-reminders
  Scenario: The dashboard has my reminders as I changed them in the Studio
    Given my reminders are:
      | reminder     |
      | Feed the cat |
      | Water        |
    When I change the reminder "Water" to "Glass of water"
    Then the dashboard's reminders are:
      | reminder       |
      | Feed the cat   |
      | Glass of water |

  @screen @53/reminders-changed @show/undo-a-removed-reminder
  Scenario: I can add, change, move and remove my reminders, and put one back
    Given my reminders are:
      | reminder        |
      | Feed the cat    |
      | Fill the kettle |
      | Water           |
    And I am on the Pre-show check page
    When I type "Close the window" in "Add a reminder"
    And I press the key "Enter"
    And I change the reminder "Water" to "Glass of water"
    Then my reminders are:
      | reminder         |
      | Feed the cat     |
      | Fill the kettle  |
      | Glass of water   |
      | Close the window |
    When I go to "the handle of Glass of water" with the keyboard
    And I press the key "Up"
    And I press the key "Up"
    Then my reminders are:
      | reminder         |
      | Glass of water   |
      | Feed the cat     |
      | Fill the kettle  |
      | Close the window |
    When I drag "Close the window" above "Glass of water"
    And I press "Remove" on "Glass of water"
    Then I am told "Reminder removed"
    And my reminders are:
      | reminder         |
      | Close the window |
      | Feed the cat     |
      | Fill the kettle  |
    When I press "Undo"
    Then my reminders are:
      | reminder         |
      | Close the window |
      | Glass of water   |
      | Feed the cat     |
      | Fill the kettle  |

  @screen @show/empty-and-too-many-reminders
  Scenario: A reminder needs words, and there can be 20
    Given I have 20 reminders
    When I open the Pre-show check page
    Then the page says "There can be 20 reminders. Remove one to add another."
    When I change the reminder "Reminder 20" to ""
    Then the page says "Write the reminder, or remove it."

  @screen @show/reminder-back-into-a-full-list
  Scenario: A reminder can't go back into a full list, and ShowSteward says what to do
    Given I have 20 reminders
    And I am on the Pre-show check page
    When I press "Remove" on "Reminder 1"
    And the reminder "Glass of water" is added in another window
    And I press "Undo"
    Then I am told "Reminder not put back"
    And the page says 'There can be 20 reminders. Remove one, then add "Reminder 1" again.'

  @core @show/reminders-clear-10-minutes-after @show/reminders-stay-in-a-short-drop @show/reminders-clear-for-the-next-stream @53/reminders-clear-after-stream
  Scenario: Ticks stay through a short drop, and clear after a stream, even one that ended while ShowSteward was closed
    Given I am live
    And every reminder is ticked
    When my stream drops
    And my stream comes back within 10 minutes
    Then every reminder is ticked
    When I run the pre-show check
    And my stream ends
    And 10 minutes pass
    Then no reminder is ticked
    And the pre-show check asks to be done again
    When I tick every reminder
    And my stream starts
    And I close ShowSteward
    And my stream ends
    And 1 day passes
    And my stream starts
    And I start ShowSteward
    Then no reminder is ticked

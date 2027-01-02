Feature: The steps of a rule

  Background:
    Given I have the rule "Water", with:
      | what    | is                           |
      | Trigger | Someone chats                |
      | Step    | Send a chat message: "Water" |
      | Step    | Send a chat message: "Done?" |
      | Step    | Wait 2 seconds               |

  @screen @8a/reorder-steps
  Scenario: I move a wait with the arrow keys, and get a deleted step back
    Given I have the rule "Water" open
    When I go to "Move Wait 2 seconds" with the keyboard
    And I press the key "Up"
    Then the steps are:
      | number | step                         |
      | 1      | Send a chat message: "Water" |
      |        | Wait 2 seconds               |
      | 2      | Send a chat message: "Done?" |
    And the keyboard is on "Move Wait 2 seconds"
    When I press "Remove the wait of 2 seconds"
    Then the steps are:
      | number | step                         |
      | 1      | Send a chat message: "Water" |
      | 2      | Send a chat message: "Done?" |
    When 9 seconds pass
    And I press "Undo"
    Then the steps are:
      | number | step                         |
      | 1      | Send a chat message: "Water" |
      |        | Wait 2 seconds               |
      | 2      | Send a chat message: "Done?" |

  @screen @8a/step-menu-and-groups
  Scenario: Opening, copying and moving steps
    Given I have the rule "Water" open
    When I open "Step 1"
    And I open "Step 2"
    Then "Step 1" closes
    And the page says "Done?" only in the box of "Step 2"
    When I open the menu of "Step 2"
    Then I can press:
      | button              |
      | Duplicate this step |
      | Copy                |
      | Move to the top     |
      | Move to the bottom  |
      | Add a wait after it |
      | Delete              |
    When I press "Duplicate this step"
    And I open "Step 3"
    And I choose "Move to the top" in the menu of "Step 3"
    Then the steps are:
      | number | step                         |
      | 1      | Send a chat message: "Done?" |
      | 2      | Send a chat message: "Water" |
      | 3      | Send a chat message: "Done?" |
      |        | Wait 2 seconds               |
    And "Step 1" is open

  @screen @commands/paste-a-step
  Scenario: I paste a step into a group
    Given I have the rule "Water" open
    When I choose "Copy" in the menu of "Step 1"
    And I add the step "Do several at the same time"
    Then each of its groups has one "Add"
    When I press "Add" on "Together 1"
    Then I can press:
      | button                      |
      | A step                      |
      | A wait                      |
      | Paste "Send a chat message" |
    When I press 'Paste "Send a chat message"'
    Then "Together 1" says 'Send a chat message "Water"'

  @screen @8a/steps-that-cannot-work
  Scenario: The list of steps, and closing it with Esc
    Given I have the rule "Water" open
    When I press "Add a step"
    Then I can't press "Mark a reward as done", as "Only for a rule started by a channel point reward."
    And I can press:
      | button                      |
      | Lower, raise, pause or skip |
      | Play a sound on its own     |
      | Shout out a channel         |
      | Play a playlist or a track  |
    When I type "no such step" in "Find a step"
    Then the page says 'Nothing here matches "no such step".'
    When I press the key "Escape"
    Then "Add a step" closes
    And the keyboard is on "Add a step"

  @screen @8a/step-search
  Scenario: I find a step by typing, and the one I used last comes first
    Given I have the rule "Water" open
    When I press "Add a step"
    And I type "count" in "Find a step"
    Then every step in the list is under "Counters"
    And "Add to a counter" is first in the list
    When I press the key "Enter"
    Then "Add 1 to a counter" is open
    When I press "Add a step"
    And I type "count" in "Find a step"
    Then "Add to a counter" is first in the list
    And "Add to a counter" is under "Recently used"

  @screen @8a/hold-and-release-steps
  Scenario: A rule can hold my alerts and let them play
    Given I have the rule "Water" open
    When I press "Add a step"
    Then the list "Held alerts" has:
      | step                 |
      | Hold alerts          |
      | Let held alerts play |
    When I press "Let held alerts play"
    Then "Catch up in one" is chosen
    And I can choose these for "How":
      | choice                 |
      | Catch up in one        |
      | Play them one by one   |
      | As set in Taking turns |

  @core @8a/sound-on-its-own
  Scenario: Testing a rule plays its sound, and holds no alerts
    Given my overlay is open in OBS
    And I have the rule "Quiet now", with:
      | what    | is                                    |
      | Trigger | Someone chats                         |
      | Step    | Hold alerts                           |
      | Step    | Play a sound on its own: "Soft chime" |
    When I test the rule "Quiet now"
    Then the test says:
      | line                         |
      | Trigger matched              |
      | Test run: would hold alerts. |
      | Played "Soft chime".         |
    And viewers heard "Soft chime"
    And nothing shows on stream
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays

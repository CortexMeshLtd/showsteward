Feature: Counters

  @screen @9c/new-counter
  Scenario: I make my first counter
    Given I have no counters
    When I open the Counters page
    Then the page says "No counters yet"
    And in the Studio's menu, "Counters" is between "Automation" and "Quotes"
    When I press "New counter" on "No counters yet"
    And I type "Deaths" in "Name"
    And I open the Quotes page
    Then I am asked "Save your changes to Deaths?"
    When I answer "Keep editing"
    And I press "Save"
    Then "Command" has the words "!deaths"
    And the Studio says "Counters · Deaths"
    And the preview shows "Deaths 0"
    And the list "Hotkeys" has:
      | what        | says |
      | Add 1       | Set  |
      | Take 1 away | Set  |
      | Reset to 0  | Set  |
    And the page says "No deck buttons yet"
    And I can press "Add a deck button"

  @core @9c/command-word-taken
  Scenario: A counter can't have a word or a name that is taken
    Given I have the counter "Deaths"
    And I have the command "!wins", with:
      | what          | is            |
      | Reply in chat | Ask the ghost |
    When I change the counter "Deaths" to have:
      | what    | is        |
      | Command | !commands |
    Then I am told "!commands is already a command in Commands. Choose another command for this counter."
    And the counter "Deaths" has:
      | what    | is      |
      | Command | !deaths |
    When I make the counter "DEATHS"
    Then I am told 'There is already a counter called "DEATHS".'
    When I make the counter "Wins"
    Then the counter "Wins" has:
      | what                | is  |
      | Change it from chat | off |
    When Kettle_Kat says "!wins" in chat
    Then ShowSteward says "Ask the ghost" in chat

  @screen @9c/count-up-and-down
  Scenario: The count is the same everywhere
    Given I have the counter "Deaths", with:
      | what           | is |
      | Count          | 0  |
      | Show on stream | on |
    And the Counters panel is on my dashboard
    When I open the counter "Deaths"
    And I press "Add 1" 3 times
    And I press "Take 1 away"
    Then "Count" says "2"
    And the Counters panel says "2"
    And the Counters panel says "Last: −1 by you"
    And on stream, "Deaths" says "2"
    When I open the Counters page
    Then "Deaths" says "2"

  @screen @commands/number-bumps-on-stream
  Scenario: Viewers notice the number change
    Given I have the counter "Deaths", with:
      | what           | is |
      | Count          | 12 |
      | Show on stream | on |
    And I am on the Counters page
    And on stream, "Deaths" says "12"
    When I press "+" on the counter "Deaths"
    Then on stream, "Deaths" says "13"
    And its number gives a short bump

  @core @commands/count-by-more-than-one
  Scenario: How far a counter goes with each press
    Given I have the counter "Deaths", with:
      | what             | is |
      | Count            | 2  |
      | Changes by       | 5  |
      | Lowest it can go | 1  |
    When I press "+" on the counter "Deaths"
    Then the counter "Deaths" is at 7
    When I press "−" on the counter "Deaths"
    Then the counter "Deaths" is at 2
    When I press "−" on the counter "Deaths"
    Then the counter "Deaths" is at 1
    When I press "+" on the counter "Deaths" 2 times
    And I press "Reset to 1" on the counter "Deaths"
    Then the counter "Deaths" is at 1
    When I change the counter "Deaths" to have:
      | what             | is |
      | Lowest it can go | 3  |
    Then the counter "Deaths" is at 3

  @screen @9c/step-lowest-and-reset
  Scenario: On a counter's own page, resetting asks first and moving it opens Overlay layouts
    Given I have the counter "Deaths", with:
      | what             | is |
      | Count            | 12 |
      | Lowest it can go | 1  |
    And I have the counter "Deaths" open
    When I press "Reset to 1"
    Then I am asked "Reset Deaths to 1?"
    When I answer "Keep 12"
    Then the counter "Deaths" is at 12
    When I press "Reset to 1"
    And I answer "Reset"
    Then the counter "Deaths" is at 1
    When I press "Move it in Overlay layouts"
    Then the Overlay layouts page opens
    And "Deaths" is chosen

  @core @9c/start-each-stream-at-zero
  Scenario: One counter starts each stream at 0, and another carries on
    Given I have the counter "Deaths", with:
      | what                 | is |
      | Count                | 37 |
      | Start each stream at | 0  |
    And the counter "Wins" is at 4
    When my stream starts
    Then the counter "Deaths" is at 0
    And the counter "Wins" is at 4
    When I press "+" on the counter "Deaths"
    And ShowSteward restarts
    Then the counter "Deaths" is at 1
    When my stream drops
    And my stream comes back within 10 minutes
    Then the counter "Deaths" is at 1
    When I close ShowSteward
    And my stream ends
    And 1 hour passes
    And my stream starts
    And I start ShowSteward
    Then the counter "Deaths" is at 0

  @core @9c/restart-and-delete
  Scenario: Quick presses all count and are kept, until I delete the counter
    Given I have the counter "Deaths", with:
      | what       | is          |
      | Count      | 0           |
      | Changes by | 5           |
      | Where      | Bottom left |
    When I press "+" on the counter "Deaths" 20 times
    And ShowSteward restarts
    Then the counter "Deaths" has:
      | what       | is          |
      | Count      | 100         |
      | Changes by | 5           |
      | Where      | Bottom left |
    When I delete the counter "Deaths"
    Then there is no counter "Deaths"
    And on stream, "Deaths" isn't showing

  @core @commands/last-change-says-where-from
  Scenario Outline: The last change says where it came from
    Given I have the counter "Deaths", with:
      | what        | is               |
      | Count       | 12               |
      | Hotkey      | Ctrl + Shift + D |
      | Deck button | Deaths +1        |
    And I have the rule "Fell again", with:
      | what    | is                         |
      | Trigger | Someone follows            |
      | Step    | Add to a counter: "Deaths" |
    When <what happens>
    Then the counter "Deaths" has:
      | what        | is      |
      | Count       | <count> |
      | Last change | <last>  |

    Examples:
      | what happens                        | count | last                  |
      | I press "+" on the counter "Deaths" | 13    | +1 by you             |
      | I use the hotkey "Ctrl + Shift + D" | 13    | +1 from a hotkey      |
      | I press the deck button "Deaths +1" | 13    | +1 from a deck button |
      | Kettle_Kat follows me               | 13    | +1 by a rule          |
      | ModMina says "!deaths +" in chat    | 13    | +1 by ModMina in chat |
      | I test the rule "Fell again"        | 12    |                       |

  @core @commands/pretend-count-goes-away
  Scenario: What a rehearsal counted goes away again
    Given I have the counter "Deaths", with:
      | what              | is       |
      | Count             | 4        |
      | Who can change it | Everyone |
    And I started a rehearsal
    When a pretend viewer says "!deaths +10" in chat
    And I press "+" on the counter "Deaths"
    Then the counter "Deaths" is at 15
    When I end the rehearsal
    Then the counter "Deaths" is at 5

  @core @commands/new-counter-finds-a-free-place @9c/place-and-size-on-stream
  Scenario: Where counters show on stream
    Given I have the counter "Deaths", with:
      | what           | is        |
      | Count          | 12        |
      | Show on stream | on        |
      | Where          | Top right |
    When I make the counter "Wins"
    Then on stream, "Deaths" and "Wins" are in different places
    When I change the counter "Deaths" to have:
      | what        | is          |
      | Where       | Bottom left |
      | Line up     | Left        |
      | Number size | 72 px       |
    Then on stream, "Deaths" is placed:
      | what        | is          |
      | Where       | Bottom left |
      | Line up     | Left        |
      | Number size | 72 px       |
    When I change the counter "Deaths" to have:
      | what           | is  |
      | Show on stream | off |
    Then on stream, "Deaths" isn't showing
    And on stream, "Wins" is showing
    And the counter "Deaths" is at 12
    When I change the counter "Deaths" to have:
      | what           | is |
      | Show on stream | on |
    Then on stream, "Deaths" is placed:
      | what        | is          |
      | Where       | Bottom left |
      | Line up     | Left        |
      | Number size | 72 px       |

  @screen @9c/counters-panel
  Scenario: A counter on my dashboard, from adding the panel to editing it
    Given I have the counter "Deaths", with:
      | what           | is |
      | Count          | 6  |
      | Show on stream | on |
    When I open the dashboard
    And I add the panel "Counters"
    Then the Counters panel says "Deaths"
    When I press "Add 1 to Deaths"
    And I press "7" on "Deaths"
    And I type "20" in "Deaths"
    And I press the key "Enter"
    Then "Deaths" says "20"
    When I open the menu of "Deaths"
    Then I can press:
      | button               |
      | Set to a number…     |
      | Reset to 0…          |
      | Show on stream       |
      | Show in compact mode |
      | Edit in Studio       |
    When I press "Show on stream"
    Then "Deaths" says "Not on stream"
    And "Deaths" is dimmed
    When I choose "Edit in Studio" in the menu of "Deaths"
    Then the Studio says "Counters · Deaths"
    And "Count" says "20"

  @screen @9c/long-counter-name
  Scenario: The last change, and a very long name, fit the panel
    Given I have the counter "Times I said one more run, then bed time", with:
      | what           | is |
      | Show on stream | on |
    And I pressed "+" on the counter "Times I said one more run, then bed time"
    When the dashboard is 1920 by 1080
    And I add the panel "Counters"
    And the Counters panel is wide
    Then "Last: +1 by you" is beside "Times I said one more run, then bed time"
    When the Counters panel is narrow
    Then "Last: +1 by you" is under "Times I said one more run, then bed time"
    When I open the menu of "Times I said one more run, then bed time"
    Then its name takes two lines at the top of the menu
    And the menu is as wide as any other
    And nothing is cut off

Feature: Activity lists what happened

  @screen @9l/tabs-and-empty-line @9l/run-a-command
  Scenario: From an empty Activity panel to my first command from Run
    Given nothing has happened yet
    And OBS is closed
    And I have these commands:
      | name  |
      | !hype |
      | !lurk |
    When I open the dashboard
    Then the Activity panel's header has, from left to right:
      | button |
      | All    |
      | Alerts |
      | Mod    |
      | System |
      | Run now |
      | Test    |
      | …      |
    And "Pause alerts" is above "Follows, subs, donations and commands will appear here."
    And the tabs of the Activity panel say:
      | tab    | says                                                     |
      | All    | Follows, subs, donations and commands will appear here. |
      | Alerts | Follows, subs, donations and commands will appear here. |
      | Mod    | Follows, subs, donations and commands will appear here. |
      | System | Follows, subs, donations and commands will appear here. |
    When I press "Run now"
    And I type "zzz" in "Find a command, rule or timer"
    Then the Activity panel says 'Nothing matches "zzz".'
    When I type "!hy" in "Find a command, rule or timer"
    Then the Activity panel says "!hype"
    And the Activity panel doesn't say "!lurk"
    When I press "!hype"
    Then I am told "Playing !hype"
    And Activity has:
      | line                   | tab |
      | !hype · played by hand | All |
    And the tabs of the Activity panel say:
      | tab    | says                                                                                                         |
      | Alerts | No alerts yet. Follows, subs, cheers, raids and donations will appear here.                                  |
      | Mod    | Nothing from your moderators yet. Bans, timeouts and deleted messages will appear here.                      |
      | System | Nothing here yet. The stream starting and ending, connections and anything that went wrong will appear here. |

  @screen @show/nothing-to-run-found
  Scenario: Run says so when nothing of mine is switched on
    Given I have the command "!hype"
    And the command "!hype" is off
    And the command "!commands" is off
    And I have no rules
    And I have no timed messages
    When I open the dashboard
    And I press "Run"
    And I type "zzz" in "Find a command, rule or timer"
    Then the Activity panel says "No commands, rules or timers are switched on yet. Make one in Studio."

  @screen @9l/test-follow-listed @9l/held-follow-line
  Scenario: A test alert, and then a real one that I hold
    Given it is "Friday 20:00"
    When I open the dashboard
    And I press "Test"
    And I choose "Follow"
    Then ShowSteward is asked 1 time to "Test an alert", with:
      | what  | is     |
      | Alert | Follow |
    When all the alerts have played
    Then Activity has:
      | time  | line                  | note | button | tab    |
      | 20:00 | SampleViewer followed | Test | Replay | Alerts |
    When I choose "Hold alerts" in the menu of "More alert controls"
    And Kettle_Kat follows me
    Then the Activity panel says "1 is waiting until you let them play"
    And the Activity panel says:
      | words               |
      | Kettle_Kat followed |
      | Held                |
    And Activity has:
      | time  | line                | note | button | tab    |
      | 20:00 | Kettle_Kat followed | Held |        | Alerts |
    When I press "Play them one by one"
    And Kettle_Kat's follow alert finishes
    Then Activity has:
      | time  | line                | note | button | tab    |
      | 20:00 | Kettle_Kat followed |      | Replay | Alerts |

  @core @9l/real-events-in-tabs
  Scenario: What happens on Twitch is listed once each, with who and how much
    Given I am signed in to Twitch
    When my stream starts
    And Kettle_Kat follows me
    And SubSam subscribes at tier 1
    And VipVera subscribes at tier 2
    And SubSam resubscribes for month 7 with "Still here"
    And Rookwood gifts 5 subs
    And Kettle_Kat cheers 500 bits with "well played"
    And OtherStreamer raids me with 42 viewers
    Then Activity has:
      | line                                             | tab    |
      | OtherStreamer raided with 42 viewers             | Alerts |
      | Kettle_Kat cheered 500 bits · "well played"      | Alerts |
      | Rookwood gifted 5 Tier 1 subs                    | Alerts |
      | SubSam resubscribed · 7 months · "Still here"    | Alerts |
      | VipVera subscribed at Tier 2                     | Alerts |
      | SubSam subscribed                                | Alerts |
      | Kettle_Kat followed                              | Alerts |
      | Stream started                                   | System |
    When ModMina times Rookwood out for 10 minutes
    And ModMina clears the chat
    Then Activity has:
      | line                                             | tab    |
      | Chat was cleared                                 | Mod    |
      | Rookwood was timed out for 10 minutes by ModMina | Mod    |
      | OtherStreamer raided with 42 viewers             | Alerts |
    When ModMina says "!title Nether tonight!" in chat
    Then Activity has:
      | line                                                  |
      | Title changed to Nether tonight! · by ModMina in chat |
      | Chat was cleared                                      |

  @core @9l/tests-gone-after-restart
  Scenario: What is listed, what is kept after a restart, and what waits for me
    Given I have the command "!hype"
    When I run the command "!hype" by hand
    And I send a test follow
    And all the alerts have played
    Then Activity has:
      | line                   | note | tab    |
      | SampleViewer followed  | Test | Alerts |
      | !hype · played by hand |      | All    |
    When ShowSteward restarts
    Then Activity says "!hype · played by hand"
    And Activity doesn't say "SampleViewer followed"
    When I press "Hold alerts"
    And Kettle_Kat follows me
    Then no alert plays
    And 1 alert is waiting
    When I press "Play them one by one"
    Then the alerts play in this order:
      | who        | alert  |
      | Kettle_Kat | follow |
    And 0 alerts are waiting
    When ModMina deletes 500 messages
    Then Activity says "Kettle_Kat followed"
    And Activity lists the newest 150 things moderators did

  @screen @9l/narrow-activity-head
  Scenario: In a narrow panel, Run and Test move into the menu
    Given I have these commands:
      | name  |
      | !hype |
      | !lurk |
    And SubSam resubscribed for month 14 with "Still here for the castle, the moat, the drawbridge and whatever falls down next"
    When I open the dashboard
    Then as the Activity panel gets narrower, this happens in this order:
      | what | then                    |
      | Run  | is an icon              |
      | Run  | moves into the "…" menu |
      | Test | moves into the "…" menu |
    When the Activity panel is 320 wide
    Then the Activity panel's header has, from left to right:
      | button |
      | All    |
      | Alerts |
      | Mod    |
      | System |
      | …      |
    And every panel's header is one row, all as tall as each other
    And nothing is cut off
    And 'SubSam resubscribed · 14 months · "Still here for the castle, the moat, the drawbridge and whatever falls down next"' is in view

  @screen @show/run-and-test-from-the-menu
  Scenario: Run and Test work the same from a narrow panel's menu
    Given I have the command "!hype"
    When I open the dashboard
    And the Activity panel is 320 wide
    And I choose "Run now" in the menu of "Activity"
    And I type "hype" in "Find a command, rule or timer"
    And I press "!hype"
    Then I am told "Playing !hype"
    When I choose "Test" in the menu of "Activity"
    And I choose "Follow"
    Then ShowSteward is asked 1 time to "Test an alert", with:
      | what  | is     |
      | Alert | Follow |

  @screen @9l/four-lines-with-warning
  Scenario: Activity stays readable on a small screen with a warning up
    Given the dashboard is 1366 by 768
    And my overlay is open in OBS
    And I am live
    And I have 7 counters
    And my dashboard has:
      | left | middle   | right    |
      | Chat | Music    | OBS      |
      | Chat | Activity | Activity |
      | Chat | Counters | Counters |
    When the source "Mic/Aux" is muted in OBS
    Then the dashboard says "Your microphone is muted in OBS"
    And the Activity panel shows at least 4 lines
    When I scroll over the Counters panel
    Then its last counter is in view
    And the rest of the dashboard has not moved

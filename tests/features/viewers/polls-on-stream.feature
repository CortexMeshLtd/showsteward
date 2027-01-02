Feature: Polls and predictions show on stream

  Background:
    Given I am signed in to Twitch
    And these widgets are on my overlay:
      | widget     |
      | Poll       |
      | Prediction |

  @core @9j/end-poll-now @viewers/poll-winner-shows
  Scenario Outline: Viewers see the votes, then the winner for <time>
    Given "Show the winner for" is set to "<time>" for "Poll"
    And "Show each choice's share" is set to "Votes"
    And the poll "Where do we build next?" is running, with:
      | choice              | votes |
      | The nether fortress | 10    |
      | A copper lighthouse | 10    |
    When Kettle_Kat votes for "The nether fortress"
    Then on stream, "Poll" has:
      | line                          |
      | The nether fortress, 11 votes |
      | A copper lighthouse, 10 votes |
    When I press "End now"
    Then on Twitch, "Where do we build next?" is "ended"
    And the poll "Where do we build next?" is "won by The nether fortress" on my dashboard
    And on stream, "The nether fortress" is the winner in "Poll"
    When <most of it> pass
    Then on stream, "Poll" is showing
    When 1 second passes
    Then on stream, "Poll" isn't showing

    Examples:
      | time       | most of it |
      | 10 seconds | 9 seconds  |
      | 30 seconds | 29 seconds |

  @screen @viewers/poll-tie
  Scenario: Two choices win together
    Given the poll "Where do we build next?" is running, with:
      | choice | votes |
      | Castle | 10    |
      | Dome   | 10    |
    When the poll ends
    Then on stream, "Castle" is the winner in "Poll"
    And on stream, "Dome" is the winner in "Poll"

  @core @9j/hide-poll-on-stream
  Scenario: Hide a running poll on stream
    Given the poll "Where do we build next?" is running
    When I press "Hide it on stream"
    Then I am told "The poll is hidden on stream. It still runs on Twitch."
    And on stream, "Poll" isn't showing
    And on Twitch, "Where do we build next?" is "running"
    And the poll "Where do we build next?" is "hidden on stream" on my dashboard
    When I press "Show it on stream again"
    Then I am told "The poll shows on stream again."
    And on stream, "Poll" is showing
    When I press "Hide it on stream"
    And I press "End now"
    And I start the poll "Which boss first?"
    Then on stream, "Poll" says "Which boss first?"
    When I press "End and take it out of chat"
    Then I am told "Poll ended and taken out of chat"
    And on Twitch, "Which boss first?" is "taken out of chat"
    And on stream, "Poll" isn't showing

  @core @viewers/hidden-poll-after-restart
  Scenario: A hidden poll stays hidden after a restart
    Given the poll "Where do we build next?" is running
    When I press "Hide it on stream"
    And ShowSteward restarts
    Then the poll "Where do we build next?" is "hidden on stream" on my dashboard
    And on stream, "Poll" isn't showing

  @core @viewers/poll-from-twitch
  Scenario: Polls started on Twitch's own page
    Given "Polls started on Twitch too" is on
    When the poll "Which boss first?" starts on Twitch's own page
    Then the poll "Which boss first?" is "running" on my dashboard
    And on stream, "Poll" is showing
    When Twitch's moderation takes the poll down
    Then on stream, "Poll" isn't showing
    When I turn off "Polls started on Twitch too"
    And the poll "Which map?" starts on Twitch's own page
    Then the poll "Which map?" is "running" on my dashboard
    And on stream, "Poll" isn't showing

  @core @viewers/backup-leaves-poll-alone
  Scenario: Bringing back a backup leaves a running poll alone
    Given "Polls started on Twitch too" is off
    And I made the backup "Last week"
    And the poll "Where do we build next?" is running
    When I restore the backup "Last week"
    Then on Twitch, "Where do we build next?" is "running"
    And the poll "Where do we build next?" is "running" on my dashboard
    And on stream, "Poll" is showing

  @core @viewers/poll-ended-while-away
  Scenario: A poll lives through a lost connection and a restart
    Given the poll "Where do we build next?" is running
    When Twitch can't be reached
    And the poll ends
    And 5 minutes pass
    And Twitch answers again
    Then on stream, "Poll" isn't showing
    And the poll "Where do we build next?" is "ended" on my dashboard
    When ShowSteward restarts
    Then the poll "Where do we build next?" is "ended" on my dashboard
    And the list "Recent questions" has:
      | question                |
      | Where do we build next? |

  @core @9j/start-and-lock-prediction @viewers/pay-out
  Scenario: A prediction on stream, until the winners are paid
    Given the prediction "Do we beat the wither first try?" is running, with:
      | outcome        | points | people |
      | Yes, first try | 12,400 | 41     |
      | No chance      | 6,800  | 26     |
    When Kettle_Kat puts 100 points on "No chance"
    Then on stream, "Prediction" has:
      | line                                          |
      | Yes, first try, 64%, 12,400 points, 41 people |
      | No chance, 36%, 6,900 points, 27 people       |
    When I press "Lock now"
    Then on Twitch, "Do we beat the wither first try?" is "locked"
    And the prediction "Do we beat the wither first try?" is "locked" on my dashboard
    And on stream, "Prediction" says "Locked"
    When I pay out "No chance"
    Then on Twitch, "Do we beat the wither first try?" is "paid out to No chance"
    And I am told "Paid out. 27 people shared 19,300 points."
    And on stream, "No chance" is the winner in "Prediction"
    When 10 seconds pass
    Then on stream, "Prediction" isn't showing

  @core @viewers/cancel-a-prediction
  Scenario Outline: Cancel a prediction, with "<when it is cancelled>"
    Given "When it's cancelled" is set to "<when it is cancelled>"
    And the prediction "Do we beat the wither first try?" is locked
    When I press "Cancel and give points back"
    Then on Twitch, "Do we beat the wither first try?" is "cancelled, and the points given back"
    And I am told "Cancelled. Everyone got their points back."
    And <on stream>
    When 10 seconds pass
    Then on stream, "Prediction" isn't showing

    Examples:
      | when it is cancelled     | on stream                                                 |
      | Say points were returned | on stream, "Prediction" says "Cancelled, points returned" |
      | Just hide it             | on stream, "Prediction" isn't showing                     |

  @screen @viewers/poll-from-start-to-winner
  Scenario: A poll from my dashboard to OBS
    Given my overlay is open in OBS
    And the poll "Where do we build next?" is running, with:
      | choice              | votes |
      | The nether fortress | 11    |
      | A copper lighthouse | 10    |
    And the Poll and prediction panel is on my dashboard
    When I press "End now"
    Then on stream, "The nether fortress" is the winner in "Poll"
    And "The nether fortress" says "(won)"
    When 10 seconds pass
    Then on stream, "Poll" isn't showing

Feature: The list of recent donations

  @screen @44/recent-events-and-replay
  Scenario: A donation in the list, while it waits, once it has played, and beside a private one
    Given Ko-fi is connected
    And Rookwood donated £3.00 on Ko-fi
    And all the alerts have played
    And SubSam asked Ko-fi to keep them private
    And I am on the Ko-fi page
    When Kettle_Kat donates £5.00 on Ko-fi with "for the <b>new</b> mic"
    Then the list "Recent events" has:
      | what                     | detail                                 | its alert        | button |
      | Kettle_Kat donated £5.00 | "for the <b>new</b> mic" · today 19:00 | Waiting its turn |        |
      | Rookwood donated £3.00   | Today 19:00                            | Alert played     | Replay |
    When Kettle_Kat's donation alert finishes
    Then "Kettle_Kat donated £5.00" says "Alert played"
    When SubSam donates £2.00 on Ko-fi
    Then "Someone donated £2.00" says "Asked to stay private"
    When I press "Replay" on "Rookwood donated £3.00"
    Then I am told "Replaying alert"

  @screen @donations/list-names-each-kind
  Scenario: What the list says of each kind of payment
    Given these came from Ko-fi:
      | who        | amount | for                   | its alert                 |
      | Kettle_Kat | £5.00  | a donation            | waits for the next stream |
      | Kettle_Kat | £4.00  | a new membership      | played                    |
      | Kettle_Kat | £4.00  | the next month        | none                      |
      | Kettle_Kat | £6.00  | 1 thing from my shop  | played                    |
      | Kettle_Kat | £12.00 | 2 things from my shop | played                    |
      | Kettle_Kat | £30.00 | a commission          | played                    |
      | a test     | £3.00  | a donation            | played                    |
    And these came from Patreon:
      | who       | amount | for              | its alert |
      | Rookwood  | £10.00 | the next month   | none      |
      | Rookwood  | £10.00 | a new membership | played    |
      | Anonymous | £10.00 | a new membership | played    |
    And these came from Fourthwall:
      | who        | amount | for             | its alert |
      | Kettle_Kat | £25.00 | 5 gifts to chat | played    |
    And these came from Streamlabs:
      | who     | amount | for        | its alert |
      | Someone | £5.00  | a donation | played    |
    When I open the Ko-fi page
    Then the list "Recent events" has:
      | what                                       | its alert              |
      | Kettle_Kat donated £5.00                   | Plays when you go live |
      | Kettle_Kat became a member, £4.00          | Alert played           |
      | Kettle_Kat renewed their membership, £4.00 | Listed only            |
      | Kettle_Kat bought 1 thing, £6.00           | Alert played           |
      | Kettle_Kat bought 2 things, £12.00         | Alert played           |
      | Kettle_Kat commissioned you, £30.00        | Alert played           |
      | Test from Ko-fi, £3.00                     | Alert played           |
    When I open the Patreon page
    Then the list "Recent events" has:
      | what                              | its alert    |
      | Rookwood paid again, £10.00       | Listed only  |
      | Rookwood became a member, £10.00  | Alert played |
      | Anonymous became a member, £10.00 | Alert played |
      | Connected                         |              |
    When I open the Fourthwall page
    Then the list "Recent events" has:
      | what                                      | its alert    |
      | Kettle_Kat gifted 5 gifts to chat, £25.00 | Alert played |
      | Connected                                 |              |
    When I open the Streamlabs page
    Then the list "Recent events" has:
      | what                  | its alert    |
      | Someone donated £5.00 | Alert played |
      | Connected             |              |

  @screen @44/smallest-amount-and-alerts-off
  Scenario: One that was only listed says why, and several say it once
    Given my Ko-fi settings are:
      | setting                             | is    |
      | Smallest amount that plays an alert | £2.00 |
    And Kettle_Kat donated £1.00 on Ko-fi
    When I open the Ko-fi page
    Then "Kettle_Kat donated £1.00" says "Listed only"
    And "Kettle_Kat donated £1.00" says "Under your £2.00 minimum"
    When Rookwood donates £1.50 on Ko-fi
    Then "2 donations were only listed" says "Under your £2.00 minimum"
    And the page says "Under your £2.00 minimum" 1 time
    When I press "Replay them"
    Then I am told "Replaying 2 alerts"
    When I turn off "Play alerts for what Ko-fi sends"
    And SubSam donates £9.00 on Ko-fi
    Then "SubSam donated £9.00" says "Alert switched off for Ko-fi"

  @core @donations/list-keeps-30-days
  Scenario Outline: The list keeps 30 days
    Given Ko-fi is connected
    And Rookwood donated £3.00 on Ko-fi
    When <time> pass
    And 2 people donate £1.00 on Ko-fi
    Then Ko-fi has <listed> recent events
    And Rookwood <is> in Ko-fi's recent events

    Examples:
      | time    | listed | is    |
      | 29 days | 3      | is    |
      | 31 days | 2      | isn't |

  @core @donations/list-keeps-500
  Scenario Outline: The list keeps the newest 500
    Given Rookwood donated £3.00 on Ko-fi
    And 498 people have donated on Ko-fi since
    When <many> people donate £1.00 on Ko-fi
    Then Ko-fi has 500 recent events
    And Rookwood <is> in Ko-fi's recent events

    Examples:
      | many | is    |
      | 1    | is    |
      | 2    | isn't |

  @core @donations/waiting-one-never-dropped
  Scenario: A donation waiting for my next stream is never dropped
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And I closed ShowSteward
    And Kettle_Kat donated £5.00 on Ko-fi
    And I started ShowSteward
    When 31 days pass
    And Rookwood donates £3.00 on Ko-fi
    Then Kettle_Kat is in Ko-fi's recent events

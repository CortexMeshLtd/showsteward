Feature: Donations made while I was away

  @core @41/donated-while-closed
  Scenario: Made while ShowSteward was closed, they are listed and counted, with no alert
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "List them in Activity, no alert"
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | So far | £10.00    |
    And I have the rule "Thanks", with:
      | what        | is                       |
      | Starts from | A donation               |
      | Does        | Say "Thank you!" in chat |
    And I closed ShowSteward
    When Kettle_Kat donates £5.00 on Ko-fi
    And I start ShowSteward
    Then no alert plays
    And nothing is said in chat
    And the goal "Mic fund" is at 15
    And Ko-fi's recent events are:
      | who        | amount | why it was only listed               |
      | Kettle_Kat | £5.00  | Arrived while ShowSteward was closed |

  @core @donations/closed-play-when-live
  Scenario: Or they play when I next go live, in the order they were made
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And I am not live
    And I closed ShowSteward
    When these people donate on Ko-fi:
      | who        | amount |
      | Kettle_Kat | £5.00  |
      | Rookwood   | £20.00 |
      | SubSam     | £3.00  |
    And I start ShowSteward
    Then no alert plays
    And Ko-fi's recent events are:
      | who        | amount | its alert                 |
      | SubSam     | £3.00  | waits for the next stream |
      | Rookwood   | £20.00 | waits for the next stream |
      | Kettle_Kat | £5.00  | waits for the next stream |
    When my stream starts
    Then the alerts play in this order:
      | who        | alert    |
      | Kettle_Kat | donation |
      | Rookwood   | donation |
      | SubSam     | donation |
    When all the alerts have played
    And I close ShowSteward
    And VipVera donates £7.00 on Ko-fi
    And I start ShowSteward
    Then VipVera's donation alert plays with "£7.00"
    And 1 alert plays

  @core @donations/closed-stream-ends-early
  Scenario Outline: My stream stops before they have all played, and the rest wait for the next one
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And "When you go offline" is set to "<when offline>"
    And I closed ShowSteward
    And these people donated on Ko-fi:
      | who        | amount |
      | Kettle_Kat | £5.00  |
      | Rookwood   | £20.00 |
      | SubSam     | £3.00  |
      | VipVera    | £4.00  |
      | ModMina    | £6.00  |
      | NewHere    | £7.00  |
    And I started ShowSteward
    When my stream starts
    And Rookwood's donation alert finishes
    And 2 seconds pass
    Then SubSam's donation alert is playing
    When <it stops>
    Then SubSam's donation alert is playing
    When SubSam's donation alert finishes
    Then no alert plays
    And Ko-fi's recent events are:
      | who        | amount | its alert                 |
      | NewHere    | £7.00  | waits for the next stream |
      | ModMina    | £6.00  | waits for the next stream |
      | VipVera    | £4.00  | waits for the next stream |
      | SubSam     | £3.00  | played                    |
      | Rookwood   | £20.00 | played                    |
      | Kettle_Kat | £5.00  | played                    |
    When <it carries on>
    Then the alerts play in this order:
      | who     | alert    |
      | VipVera | donation |
      | ModMina | donation |
      | NewHere | donation |

    Examples:
      | when offline          | it stops        | it carries on                          |
      | Clear what's waiting  | my stream ends  | my stream starts                       |
      | Keep it for next time | my stream ends  | my stream starts                       |
      | Clear what's waiting  | my stream drops | my stream comes back within 10 minutes |

  @core @donations/closed-restart-half-way
  Scenario: ShowSteward restarts before they have all played, and the rest play after it
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And I closed ShowSteward
    And these people donated on Ko-fi:
      | who        | amount |
      | Kettle_Kat | £5.00  |
      | Rookwood   | £20.00 |
      | SubSam     | £3.00  |
      | VipVera    | £4.00  |
      | ModMina    | £6.00  |
      | NewHere    | £7.00  |
    And I started ShowSteward
    When my stream starts
    And Rookwood's donation alert finishes
    And 2 seconds pass
    Then SubSam's donation alert is playing
    When ShowSteward restarts
    Then the alerts play in this order:
      | who     | alert    |
      | VipVera | donation |
      | ModMina | donation |
      | NewHere | donation |
    And Ko-fi's recent events are:
      | who        | amount | its alert |
      | NewHere    | £7.00  | played    |
      | ModMina    | £6.00  | played    |
      | VipVera    | £4.00  | played    |
      | SubSam     | £3.00  | played    |
      | Rookwood   | £20.00 | played    |
      | Kettle_Kat | £5.00  | played    |

  @core @donations/closed-change-my-mind
  Scenario: I change my mind and only want them listed
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And I closed ShowSteward
    And Kettle_Kat donated £5.00 on Ko-fi
    And I started ShowSteward
    When I set "Donations that arrive while ShowSteward is closed" to "List them in Activity, no alert"
    Then Ko-fi's recent events are:
      | who        | amount | why it was only listed               |
      | Kettle_Kat | £5.00  | Arrived while ShowSteward was closed |
    When my stream starts
    Then no alert plays

  @core @donations/closed-smallest-amount-now
  Scenario: The smallest amount I have now decides, and Ko-fi's own test never waits
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "Play them when I next go live"
    And I closed ShowSteward
    And Kettle_Kat donated £3.00 on Ko-fi
    And I sent a test of £4.00 from Ko-fi
    When I start ShowSteward
    Then Ko-fi's recent events are:
      | who        | amount | its alert                 |
      | a test     | £4.00  | none                      |
      | Kettle_Kat | £3.00  | waits for the next stream |
    When I change my Ko-fi settings to:
      | setting                             | is    |
      | Smallest amount that plays an alert | £5.00 |
    And my stream starts
    Then no alert plays
    And Ko-fi's recent events are:
      | who        | amount | why it was only listed               |
      | a test     | £4.00  | Arrived while ShowSteward was closed |
      | Kettle_Kat | £3.00  | Under your £5.00 minimum             |

  @core @donations/closed-by-service
  Scenario Outline: Which services hand over what I missed
    Given <service> is connected
    And I closed ShowSteward
    When Kettle_Kat donates £5.00 on <service>
    And I start ShowSteward
    Then <service> has <number> recent events
    And no alert plays

    Examples:
      | service        | number |
      | Ko-fi          | 1      |
      | Tiltify        | 1      |
      | DonorDrive     | 1      |
      | Twitch charity | 0      |
      | StreamElements | 0      |
      | Streamlabs     | 0      |

  @core @41/donated-while-offline
  Scenario: Made while my internet was off, a donation plays its alert late, live or not
    Given Ko-fi is connected
    And I am not live
    When my internet goes off
    And Kettle_Kat donates £5.00 on Ko-fi
    And 2 minutes pass
    And my internet comes back
    Then Kettle_Kat's donation alert plays with "£5.00"
    And 1 alert plays

  @core @donations/late-counted-at-once
  Scenario: Late donations count at once, and their alerts wait while I have alerts paused
    Given Ko-fi is connected
    And I am live
    And alerts are paused
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | So far | £0.00     |
    And I have the widget "Top of the stream"
    And I have the widget "Latest donation"
    And I have the widget "Event list"
    When my internet goes off
    And these people donate on Ko-fi:
      | who        | amount |
      | Kettle_Kat | £5.00  |
      | Rookwood   | £20.00 |
    And 2 minutes pass
    And my internet comes back
    Then no alert plays
    And the goal "Mic fund" is at 25
    And on stream, "Top of the stream" says "Rookwood"
    And on stream, "Latest donation" says "Rookwood £20.00"
    And on stream, "Event list" has:
      | line              |
      | Rookwood £20.00   |
      | Kettle_Kat £5.00  |
    When I let alerts play again
    Then the alerts play in this order:
      | who        | alert    |
      | Kettle_Kat | donation |
      | Rookwood   | donation |

  @core @donations/new-one-not-behind-late-ones
  Scenario: A new donation doesn't wait behind ten late ones
    Given Ko-fi is connected
    When my internet goes off
    And 10 people donate £3.00 on Ko-fi
    And 2 minutes pass
    And my internet comes back
    And 5 seconds pass
    And Kettle_Kat donates £5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays before at least 7 of the late ones

  @core @donations/late-follow-my-choices-now
  Scenario: Alerts I switch off meanwhile don't play
    Given Ko-fi is connected
    And alerts are paused
    When the relay can't be reached
    And Kettle_Kat donates £5.00 on Ko-fi
    And 2 minutes pass
    And Rookwood follows me
    And SubSam subscribes at tier 1
    And the relay answers again
    Then Kettle_Kat's donation alert is waiting
    When I change my Ko-fi settings to:
      | setting                          | is  |
      | Play alerts for what Ko-fi sends | off |
    And I let alerts play again
    Then the alerts play in this order:
      | who      | alert  |
      | Rookwood | follow |
      | SubSam   | sub    |
    And Kettle_Kat's donation alert doesn't play
    And Ko-fi's recent events are:
      | who        | amount | why it was only listed       |
      | Kettle_Kat | £5.00  | Alert switched off for Ko-fi |

  @core @donations/closed-before-its-turn
  Scenario Outline: ShowSteward closes before a late donation has its turn
    Given Ko-fi is connected
    And "Donations that arrive while ShowSteward is closed" is set to "<choice>"
    And I am not live
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | So far | £0.00     |
    And alerts are paused
    When the relay can't be reached
    And Kettle_Kat donates £5.00 on Ko-fi
    And 2 minutes pass
    And Rookwood follows me
    And SubSam subscribes at tier 1
    And the relay answers again
    Then Kettle_Kat's donation alert is waiting
    When ShowSteward restarts
    Then Ko-fi counts 1 event this month
    And Ko-fi's recent events are:
      | who        | amount | its alert   | why it was only listed |
      | Kettle_Kat | £5.00  | <its alert> | <why>                  |
    When my stream starts
    Then <alerts> plays
    And the goal "Mic fund" is at 5

    Examples:
      | choice                          | its alert                 | why                                        | alerts   |
      | List them in Activity, no alert | none                      | ShowSteward closed before its alert played | no alert |
      | Play them when I next go live   | waits for the next stream |                                            | 1 alert  |

  @core @42/donation-while-asleep
  Scenario Outline: Made while my PC slept, a donation plays within a minute of it waking
    Given <service> is connected
    When my PC goes to sleep
    And Kettle_Kat donates £5.00 on <service>
    And my PC wakes up
    Then Kettle_Kat's donation alert plays with "£5.00"

    Examples:
      | service    |
      | Tiltify    |
      | DonorDrive |

  @core @donations/hundreds-while-away
  Scenario: Hundreds of donations while my PC slept
    Given Tiltify is connected
    When my PC goes to sleep
    And 210 people donate £3.00 on Tiltify
    And my PC wakes up
    Then Tiltify has 210 recent events

  @by-hand @41a/relay-front-page @41/cut-off-with-real-relay @41a/long-quiet-connection @41a/held-while-closed @to-build
  Scenario: The real relay, after hours of quiet, a pulled cable and a closed ShowSteward
    Given the real Ko-fi is connected
    And ShowSteward has been open for 3 hours with nothing from Ko-fi
    When I open "https://relay.showsteward.com" in my browser
    Then it shows one line of text saying what it is
    When somebody makes a real donation on my Ko-fi page
    Then the Donation alert plays with their name and the amount within a few seconds
    When I pull out my PC's network cable, somebody donates on Ko-fi, and I plug the cable in again
    Then the donation's alert plays
    When I close ShowSteward, send a test from Ko-fi, and open ShowSteward
    Then the test is in Ko-fi's recent events

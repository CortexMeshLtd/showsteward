Feature: A donation plays its alert

  @core @41/real-donation @41/replay-from-kofi
  Scenario: A donation, from its alert to its replay
    Given Ko-fi is connected
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | So far | £0.00     |
    And I have the rule "Thanks", with:
      | what        | is                       |
      | Starts from | A donation               |
      | Does        | Say "Thank you!" in chat |
    When Kettle_Kat donates £5.00 on Ko-fi with "for the new mic"
    Then Kettle_Kat's donation alert plays with "£5.00"
    And viewers see "for the new mic"
    And 1 alert plays
    And ShowSteward says "Thank you!" in chat
    When all the alerts have played
    And I replay Kettle_Kat's donation alert
    Then Kettle_Kat's donation alert plays with "£5.00"
    And nothing is said in chat
    And the goal "Mic fund" is at 5
    And Ko-fi counts 1 event this month
    And Ko-fi's recent events are:
      | who        | amount | message         |
      | Kettle_Kat | £5.00  | for the new mic |
    And Activity has:
      | line                                                    |
      | Kettle_Kat donated £5.00 on Ko-fi · "for the new mic" |

  @core @donations/each-kind-its-own-alert @80/fourthwall-events
  Scenario Outline: Each kind of payment has an alert of its own
    Given <service> can be connected in this version
    And <service> is connected
    When Kettle_Kat pays <amount> on <service> for "<what>"
    Then Kettle_Kat's <alert> alert plays with "<with>"
    And 1 alert plays
    And viewers see "<first line>"
    And viewers see "<second line>"

    Examples:
      | service    | amount | what                     | alert        | with   | first line                        | second line              |
      | Ko-fi      | £6.00  | 1 thing from my shop     | shop order   | £6.00  | Kettle_Kat bought something       | from the Ko-fi shop      |
      | Ko-fi      | £12.00 | 3 things from my shop    | shop order   | £12.00 | Kettle_Kat bought 3 things        | from the Ko-fi shop      |
      | Fourthwall | £7.50  | a donation               | donation     | £7.50  | Kettle_Kat                        | £7.50                    |
      | Fourthwall | £25.00 | 2 things from my shop    | shop order   | £25.00 | Kettle_Kat bought 2 things        | from the Fourthwall shop |
      | Fourthwall | £10.00 | a new membership in Gold | membership   | Gold   | Kettle_Kat became a member        | Gold                     |
      | Fourthwall | £60.00 | 5 of the gift Hoodie     | gift to chat | Hoodie | Kettle_Kat gifted 5 gifts to chat | Hoodie                   |

  @core @donations/no-message-no-second-line
  Scenario Outline: A membership or a commission without a message has no second line
    Given Ko-fi is connected
    When Kettle_Kat pays <amount> on Ko-fi for "<what>"
    Then Kettle_Kat's <alert> alert plays
    And 1 alert plays
    And viewers see "<first line>"
    And the alert on stream has no second line

    Examples:
      | amount | what             | alert      | first line                 |
      | £4.00  | a new membership | membership | Kettle_Kat became a member |
      | £30.00 | a commission     | commission | Kettle_Kat commissioned    |

  @core @41/membership-and-renewal
  Scenario: A membership plays its alert once, and not again next month
    Given Ko-fi is connected
    When Kettle_Kat pays £4.00 on Ko-fi for "a new membership"
    Then Kettle_Kat's membership alert plays
    When 28 days pass
    And Kettle_Kat pays £4.00 on Ko-fi for "the next month"
    Then no alert plays
    And Ko-fi's recent events are:
      | who        | amount | for              |
      | Kettle_Kat | £4.00  | the next month   |
      | Kettle_Kat | £4.00  | a new membership |

  @core @41/private-donation
  Scenario: Somebody who wants to stay private does
    Given Ko-fi is connected
    And Kettle_Kat asked Ko-fi to keep them private
    When Kettle_Kat donates £2.00 on Ko-fi with "from Kettle_Kat"
    Then somebody's donation alert plays with "£2.00"
    And viewers see "Someone"
    And viewers don't see "Kettle_Kat"
    And Activity says "Someone donated £2.00 on Ko-fi"
    And Activity doesn't say "Kettle_Kat"
    And Ko-fi's recent events are:
      | who     | amount | message |
      | Someone | £2.00  |         |

  @core @41/under-smallest-amount
  Scenario Outline: The smallest amount that plays an alert
    Given Ko-fi is connected
    And "Your currency" is set to "Pounds (£)"
    And my Ko-fi settings are:
      | setting                             | is    |
      | Smallest amount that plays an alert | £2.00 |
    And I have the rule "Thanks", with:
      | what        | is                       |
      | Starts from | A donation               |
      | Does        | Say "Thank you!" in chat |
    When Kettle_Kat donates <amount> on Ko-fi
    Then <alerts> plays
    And ShowSteward says "Thank you!" in chat
    And Ko-fi counts 1 event this month
    And Ko-fi's recent events are:
      | who        | amount   | why it was only listed |
      | Kettle_Kat | <amount> | <why>                  |

    Examples:
      | amount  | alerts   | why                      |
      | £1.99   | no alert | Under your £2.00 minimum |
      | £2.00   | 1 alert  |                          |
      | £5.00   | 1 alert  |                          |
      | US$1.00 | 1 alert  |                          |

  @core @donations/alerts-off
  Scenario: Alerts switched off for one service, and the Donation alert itself
    Given Ko-fi is connected
    And Tiltify is connected
    And my Tiltify settings are:
      | setting                 | is  |
      | Play the Donation alert | off |
    When Kettle_Kat donates £5.00 on Tiltify
    Then no alert plays
    And Tiltify counts 1 event this month
    And Tiltify's recent events are:
      | who        | amount | why it was only listed         |
      | Kettle_Kat | £5.00  | Alert switched off for Tiltify |
    When I turn off the donation alert
    And Rookwood donates £3.00 on Ko-fi
    Then no alert plays
    And Ko-fi's recent events are:
      | who      | amount | why it was only listed                 |
      | Rookwood | £3.00  | Your "Donation" alert is switched off. |
    When I replay Rookwood's donation alert
    Then I am told 'Your "Donation" alert is switched off.'
    And no alert plays

  @core @donations/replay-one-that-never-played
  Scenario: Replaying one that never played, and when a replay can't be shown
    Given Ko-fi is connected
    And my Ko-fi settings are:
      | setting                             | is    |
      | Smallest amount that plays an alert | £2.00 |
    And Kettle_Kat donated £1.00 on Ko-fi
    When I replay Kettle_Kat's donation alert
    Then Kettle_Kat's donation alert plays with "£1.00"
    When all the alerts have played
    And I hide my overlay
    And I replay Kettle_Kat's donation alert
    Then I am told "The overlay is hidden, so nothing on it can be seen or heard. Show it again in Overlay layouts, then try again."
    And no alert plays
    When 31 days pass
    And Rookwood donates £1.00 on Ko-fi
    And I replay Kettle_Kat's donation alert
    Then I am told "That donation is no longer in the list, so its alert can't be played again."
    And no alert plays

  @core @donations/same-donation-sent-twice
  Scenario Outline: A donation that is sent twice plays once, also after a restart
    Given <service> is connected
    When Kettle_Kat donates £5.00 on <service>
    Then Kettle_Kat's donation alert plays with "£5.00"
    When all the alerts have played
    And <service> sends the last donation again
    Then no alert plays
    When ShowSteward restarts
    And <service> sends the last donation again
    Then no alert plays
    And <service> has 1 recent event

    Examples:
      | service        |
      | Ko-fi          |
      | Tiltify        |
      | DonorDrive     |
      | Twitch charity |
      | StreamElements |
      | Streamlabs     |

  @core @donations/not-a-payment-to-me
  Scenario Outline: What isn't a payment to show is left out
    Given <service> is connected
    When <service> sends "<what>"
    And Kettle_Kat pays £7.50 on <service> for "<payment>"
    Then Kettle_Kat's <alert> alert plays
    And 1 alert plays
    And <service> has 1 recent event

    Examples:
      | service        | what                                      | payment          | alert      |
      | DonorDrive     | an event's registration fee               | a donation       | donation   |
      | DonorDrive     | a donation with its amount hidden         | a donation       | donation   |
      | StreamElements | a tip that failed to go through           | a donation       | donation   |
      | StreamElements | a tip that is still being paid            | a donation       | donation   |
      | Streamlabs     | a YouTube Super Chat                      | a donation       | donation   |
      | Fourthwall     | a donation somebody never paid            | a donation       | donation   |
      | Fourthwall     | an order that was cancelled               | a donation       | donation   |
      | Fourthwall     | an order for a free sample                | a donation       | donation   |
      | Fourthwall     | a winner claiming a gift                  | a donation       | donation   |
      | Fourthwall     | a thank-you I sent to a supporter         | a donation       | donation   |
      | Patreon        | a free member who joined                  | a new membership | membership |
      | Patreon        | a member with a free trial who joined     | a new membership | membership |
      | Patreon        | a member with a gifted membership who joined | a new membership | membership |

  @core @donations/twitch-events-not-twice
  Scenario Outline: What Streamlabs and StreamElements pass on from Twitch plays once, not twice
    Given <service> is connected
    And <service> passes on what happens on Twitch
    When <happens>
    Then <who>'s <alert> alert plays
    And 1 alert plays

    Examples:
      | service        | happens                                | who          | alert  |
      | StreamElements | Kettle_Kat follows me                  | Kettle_Kat   | follow |
      | Streamlabs     | Kettle_Kat follows me                  | Kettle_Kat   | follow |
      | Streamlabs     | SubSam subscribes at tier 1            | SubSam       | sub    |
      | Streamlabs     | Kettle_Kat cheers 100 bits             | Kettle_Kat   | cheer  |
      | Streamlabs     | OtherStreamer raids me with 42 viewers | OtherStreamer | raid  |

  @core @donations/full-disk-still-plays
  Scenario: A full disk costs nobody their alert
    Given Ko-fi is connected
    And my disk is full
    When Kettle_Kat donates £5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays with "£5.00"
    When all the alerts have played
    And my disk has room again
    Then Ko-fi has 1 recent event
    And no alert plays

  @core @donations/huge-name-and-message
  Scenario: A very long name and message are cut short
    Given Ko-fi is connected
    When somebody with a name of 300 letters donates £5.00 on Ko-fi with a message of 5000 letters
    Then somebody's donation alert plays with "£5.00"
    And viewers see 39 letters of the "name"
    And viewers see 500 letters of the "message"

  @core @donations/long-message-longer-alert @75/long-message-longer-alert
  Scenario Outline: A long message keeps the alert up for longer, unless I set how long
    Given Ko-fi is connected
    And the donation alert has:
      | what              | is      |
      | How long it stays | <stays> |
    When Kettle_Kat donates £5.00 on Ko-fi with a message of <words> words
    Then the donation alert is up for "<time>"

    Examples:
      | stays     | words | time                          |
      | not set   | 15    | its usual time                |
      | not set   | 20    | 1.5 seconds longer than usual |
      | not set   | 35    | 6 seconds longer than usual   |
      | not set   | 60    | 6 seconds longer than usual   |
      | 3 seconds | 40    | 3 seconds                     |

  @screen @44/kofi-alert-editors
  Scenario Outline: Memberships, shop orders and commissions have words, values and a sample of their own
    Given I am on the Alerts page
    When I press "Edit" on "<alert>"
    Then the page says "<when it plays>"
    And the page says "<help>"
    And these say:
      | what        | says          |
      | First line  | <first line>  |
      | Second line | <second line> |
    And "Insert" says "<values>"
    And these say:
      | what        | says         |
      | {user}      | DeeDeeBricks |
      | <its own>   | <is>         |
      | {amount}    | <amount>     |
      | {message}   | <wrote>      |

    Examples:
      | alert      | when it plays                                                           | first line                                 | second line             | values                                       | its own  | is     | amount | wrote                    | help                                                                       |
      | Membership | Plays when someone starts a membership on Ko-fi, Patreon, Fourthwall or Buy Me a Coffee. Renewals are listed in Activity, without an alert. | {user} became a member                     | "{message}"             | {user} {tier} {amount} {message} {service}  | {tier}   | Gold   | £4.00  | happy to help            | Hidden when they wrote nothing. The big line is the tier's name.           |
      | Shop order | Plays when someone buys from your Ko-fi, Fourthwall or Buy Me a Coffee shop.             | {user} bought {items\|something\|# things} | from the {service} shop | {user} {items} {amount} {message} {service} | {items}  | 2      | £12.00 | love the stickers        | The big line is the amount. Use {message} to show what the buyer wrote.    |
      | Commission | Plays when someone commissions you on Ko-fi or Buy Me a Coffee.                            | {user} commissioned                        | "{message}"             | {user} {amount} {message} {service}         | {amount} | £30.00 | £30.00 | a pixel portrait, please | Hidden when they wrote nothing. The big line is the amount.                |

  @journey @donations/donation-seen-on-stream
  Scenario: Donations from two services, as viewers see them
    Given my overlay is open in OBS
    And Ko-fi is connected
    And I follow "Cats in hats" on Tiltify
    And "Cats in hats" is at "£200 of £1,000"
    And I have the goal "Goal bar", with:
      | what           | is      |
      | Which campaign | Tiltify |
    When Kettle_Kat donates £5.00 on Ko-fi
    Then viewers see "Kettle_Kat"
    And viewers see "£5.00"
    When all the alerts have played
    And I open the Ko-fi page
    Then "Kettle_Kat donated £5.00" says "Alert played"
    When Rookwood donates £12.50 on Tiltify
    Then viewers see "Rookwood"
    And on stream, "Goal bar" says "£212.50 of £1,000"

Feature: Buy Me a Coffee, by a link I paste into it once

  @core @donations/bmac-coffees
  Scenario: A supporter buys me coffees, and it is a donation like any other
    Given Buy Me a Coffee is connected
    And "Goal bar" counts donations, and is at "£0 of £100"
    And the donation alert has:
      | what       | is                               |
      | First line | {user} bought {coffees} coffees! |
    When Kettle_Kat donates £15.00 on Buy Me a Coffee for 3 coffees, with "Keep it up!"
    Then Kettle_Kat's donation alert plays with "£15.00"
    And viewers see "Kettle_Kat bought 3 coffees!"
    And viewers see "Keep it up!"
    And "Goal bar" is at "£15 of £100"
    And Buy Me a Coffee's recent events are:
      | who        | amount | for       | message     |
      | Kettle_Kat | £15.00 | 3 coffees | Keep it up! |
    And Buy Me a Coffee counts 1 event this month

  @core @donations/bmac-each-kind
  Scenario Outline: Each thing a supporter can pay for plays the alert I already have for it
    Given Buy Me a Coffee is connected
    When <what happens>
    Then Rookwood's <alert> alert plays with "<big line>"

    Examples:
      | what happens                                                        | alert      | big line          |
      | Rookwood pays £12.00 on Buy Me a Coffee for "2 things from my shop" | shop order | £12.00            |
      | Rookwood pays £30.00 on Buy Me a Coffee for "a commission"          | commission | £30.00            |
      | Rookwood joins "Gold" on Buy Me a Coffee for £10.00                 | membership | Gold              |
      | Rookwood starts monthly support of £5.00 on Buy Me a Coffee         | membership | Monthly supporter |
      | Rookwood starts yearly support of £50.00 on Buy Me a Coffee         | membership | Yearly supporter  |

  @core @donations/bmac-wishlist
  Scenario: Paying towards my wishlist plays the Wishlist gift alert, and counts as money wherever a coffee does
    Given Buy Me a Coffee is connected
    And my stream started
    And "Goal bar" counts donations, and is at "£0 of £100"
    When SubSam puts £5.00 towards "Camera" on Buy Me a Coffee, with "Enjoy!"
    Then SubSam's wishlist gift alert plays with "SubSam put £5.00 towards Camera"
    And viewers don't see "Enjoy!"
    And "Goal bar" is at "£5 of £100"
    When all the alerts have played
    And Rookwood puts £20.00 towards "Camera" on Buy Me a Coffee, which pays for all of it
    Then Rookwood's wishlist gift alert plays with "Rookwood put £20.00 towards Camera"
    When all the alerts have played
    Then the wishlist gift alert has played with "Camera is fully funded"
    And "Goal bar" is at "£25 of £100"
    And Buy Me a Coffee counts 2 events this month
    When my stream ends
    Then my recap's donations come to £25.00

  @core @donations/bmac-wishlist-everywhere
  Scenario: A wishlist payment is a donation in every other place that counts money too
    Given Buy Me a Coffee is connected
    And I am live
    And I have the widget "Latest donation"
    And I have the widget "Top of the stream", with:
      | what  | is               |
      | Row 1 | Top donor        |
      | Row 2 | Biggest donation |
    And these people have Coins:
      | who    | has |
      | SubSam | 0   |
    And alerts are held
    When SubSam puts £5.00 towards "Camera" on Buy Me a Coffee
    And SubSam donates £4.00 on Buy Me a Coffee
    And SubSam puts £6.00 towards "Camera" on Buy Me a Coffee, which pays for all of it
    Then on stream, "Top of the stream" has:
      | row              | who    | amount |
      | Top donor        | SubSam | £15.00 |
      | Biggest donation | SubSam | £6.00  |
    And on stream, "Latest donation" says "SubSam £6.00"
    And these people have Coins:
      | who    | has |
      | SubSam | 300 |
    When I press "Catch up in one"
    Then the catch-up alert plays with "3 donations"

  @core @donations/bmac-hidden-note
  Scenario: A note the supporter hid is for me alone
    Given Buy Me a Coffee is connected
    And ModMina is looking at the Mod view
    And I have the rule "Thanks", with:
      | what        | is                                 |
      | Starts from | A donation                         |
      | Does        | Say "Thank you! {message}" in chat |
    When Kettle_Kat donates £5.00 on Buy Me a Coffee with the hidden note "Just for you"
    Then Kettle_Kat's donation alert plays with "£5.00"
    And viewers don't see "Just for you"
    And ModMina doesn't see "Just for you"
    And ShowSteward says "Thank you!" in chat
    And nothing is read aloud
    And Activity doesn't say "Just for you"
    And the last that Buy Me a Coffee's card tells of doesn't say "Just for you"
    And Buy Me a Coffee's recent events are:
      | who        | amount | for      | message                    |
      | Kettle_Kat | £5.00  | 1 coffee | Just for you (hidden note) |

  @core @donations/bmac-members-later
  Scenario Outline: What happens to a membership later is noted, with no alert
    Given Buy Me a Coffee is connected
    And <before>
    When <what happens>
    Then Buy Me a Coffee's recent events say "<words>"
    And Activity <Activity>
    And no alert plays

    Examples:
      | before                                                       | what happens                                | words                                  | Activity                                         |
      | Rookwood joined "Silver" on Buy Me a Coffee for £5.00        | Rookwood moves to "Gold" on Buy Me a Coffee | Rookwood changed to Gold               | says "Rookwood changed their membership to Gold" |
      | Rookwood joined "Silver" on Buy Me a Coffee for £5.00        | Rookwood pauses on Buy Me a Coffee          | Rookwood paused their membership       | doesn't say "paused"                             |
      | Rookwood joined "Silver" on Buy Me a Coffee for £5.00        | Rookwood cancels on Buy Me a Coffee         | Rookwood cancelled their membership    | says "Rookwood cancelled their membership"       |
      | Rookwood started monthly support of £5.00 on Buy Me a Coffee | Rookwood cancels on Buy Me a Coffee         | Rookwood stopped their monthly support | says "Rookwood stopped their monthly support"    |
      | Rookwood started yearly support of £50.00 on Buy Me a Coffee | Rookwood cancels on Buy Me a Coffee         | Rookwood stopped their yearly support  | says "Rookwood stopped their yearly support"     |

  @core @donations/bmac-notes-go
  Scenario Outline: What became of a membership or a payment is gone from the list after 30 days, like the payments
    Given Buy Me a Coffee is connected
    And Rookwood joined "Silver" on Buy Me a Coffee for £5.00
    And Kettle_Kat donated £15.00 on Buy Me a Coffee
    And 10 days pass
    And Rookwood cancelled on Buy Me a Coffee
    And Buy Me a Coffee refunded Kettle_Kat's £15.00
    When 29 days pass
    And <next>
    Then Buy Me a Coffee's recent events say "Rookwood cancelled their membership"
    And Buy Me a Coffee's recent events say "Kettle_Kat's £15.00 was refunded"
    When 2 days pass
    And <next>
    Then Buy Me a Coffee's recent events don't say "Rookwood cancelled their membership"
    And Buy Me a Coffee's recent events don't say "Kettle_Kat's £15.00 was refunded"

    Examples:
      | next                                    |
      | SubSam donates £3.00 on Buy Me a Coffee |
      | ShowSteward restarts                    |

  @core @donations/bmac-member-rule
  Scenario: A membership that changes or ends is in Activity, and one that is paused isn't
    Given Buy Me a Coffee is connected
    And Rookwood joined "Silver" on Buy Me a Coffee for £5.00
    When Rookwood moves to "Gold" on Buy Me a Coffee
    Then Activity says "Gold" 1 time
    When Rookwood pauses on Buy Me a Coffee
    Then Activity doesn't say "paused"
    When 1 minute passes
    And Rookwood moves to "Gold" on Buy Me a Coffee
    Then Activity says "Gold" 1 time
    When Rookwood cancels on Buy Me a Coffee
    Then Activity says "Rookwood cancelled their membership"

  @core @donations/bmac-refund
  Scenario: A refund is noted, and nothing plays or goes back down
    Given Buy Me a Coffee is connected
    And "Goal bar" counts donations, and is at "£0 of £100"
    And Kettle_Kat donated £15.00 on Buy Me a Coffee
    When Buy Me a Coffee refunds Kettle_Kat's £15.00
    Then no alert plays
    And Buy Me a Coffee's recent events say "Kettle_Kat's £15.00 was refunded"
    And Activity says "Kettle_Kat's £15.00 was refunded"
    And "Goal bar" is at "£15 of £100"

  @core @donations/bmac-names
  Scenario: Hiding every supporter's name myself
    Given Buy Me a Coffee is connected
    When I change my Buy Me a Coffee settings to:
      | setting                | is |
      | Hide supporters' names | on |
    And Rookwood donates £5.00 on Buy Me a Coffee
    Then somebody's donation alert plays with "£5.00"
    And viewers see "Someone"
    And Rookwood isn't in Buy Me a Coffee's recent events

  @core @donations/bmac-names-later
  Scenario: The names I hide stay hidden in what happens later
    Given Buy Me a Coffee is connected
    And my Buy Me a Coffee settings are:
      | setting                | is |
      | Hide supporters' names | on |
    And Rookwood joined "Silver" on Buy Me a Coffee for £5.00
    When Rookwood cancels on Buy Me a Coffee
    Then Buy Me a Coffee's recent events say "Someone cancelled their membership"
    And Activity doesn't say "Rookwood"

  @core @donations/bmac-sent-again
  Scenario: Buy Me a Coffee tries a donation again, and it plays once
    Given Buy Me a Coffee is connected
    When Kettle_Kat donates £5.00 on Buy Me a Coffee
    Then Kettle_Kat's donation alert plays with "£5.00"
    When all the alerts have played
    And Buy Me a Coffee sends the last donation again
    Then no alert plays
    And Buy Me a Coffee has 1 recent event

  @core @donations/bmac-small
  Scenario Outline: A payment under my smallest amount is listed and counted, with no alert
    Given Buy Me a Coffee is connected
    And my Buy Me a Coffee settings are:
      | setting                             | is    |
      | Smallest amount that plays an alert | £5.00 |
    When <what happens>
    Then no alert plays
    And Buy Me a Coffee counts 1 event this month

    Examples:
      | what happens                                              |
      | Kettle_Kat donates £3.00 on Buy Me a Coffee               |
      | SubSam puts £3.00 towards "Camera" on Buy Me a Coffee     |

  @core @donations/bmac-while-closed
  Scenario: A donation made while ShowSteward was closed is there when I open it
    Given Buy Me a Coffee is connected
    And I closed ShowSteward
    When Kettle_Kat donates £5.00 on Buy Me a Coffee
    And 2 hours pass
    And I start ShowSteward
    Then Buy Me a Coffee's recent events are:
      | who        | amount | for      |
      | Kettle_Kat | £5.00  | 1 coffee |

  @core @donations/bmac-connecting
  Scenario: Connecting Buy Me a Coffee, from my link to its own test, twice
    Given Buy Me a Coffee can be connected in this version
    And I am signed in to Twitch
    When I ask for my Buy Me a Coffee link
    Then ShowSteward is waiting for Buy Me a Coffee
    When I send a test of £5.00 from Buy Me a Coffee
    Then Buy Me a Coffee is connected
    And somebody's donation alert plays with "£5.00"
    And Buy Me a Coffee's recent events are:
      | who    | amount |
      | a test | £5.00  |
    And Buy Me a Coffee counts 0 events this month
    When all the alerts have played
    And I send a test of £5.00 from Buy Me a Coffee
    Then somebody's donation alert plays with "£5.00"
    When all the alerts have played
    And Kettle_Kat donates £5.00 on Buy Me a Coffee
    Then Kettle_Kat's donation alert plays with "£5.00"

  @core @donations/bmac-new-link
  Scenario: Somebody has seen my link, and a new link stops them at once
    Given Buy Me a Coffee is connected
    When somebody sends a pretend donation of £500.00 to my Buy Me a Coffee link
    Then somebody's donation alert plays with "£500.00"
    When all the alerts have played
    And I make a new Buy Me a Coffee link
    Then ShowSteward is waiting for Buy Me a Coffee
    When somebody sends a pretend donation of £500.00 to my old Buy Me a Coffee link
    Then no alert plays
    When Rookwood donates £3.00 on Buy Me a Coffee
    Then Rookwood's donation alert plays with "£3.00"
    And Buy Me a Coffee is connected

  @core @donations/bmac-disconnect
  Scenario: Disconnecting Buy Me a Coffee stops my link, and keeps my list
    Given Buy Me a Coffee is connected
    And Kettle_Kat donated £5.00 on Buy Me a Coffee
    When I disconnect Buy Me a Coffee
    Then my old Buy Me a Coffee link no longer works
    And "my Buy Me a Coffee link" isn't in my computer's secure store
    And Buy Me a Coffee's recent events are:
      | who        | amount |
      | Kettle_Kat | £5.00  |

  @core @donations/bmac-odd-messages
  Scenario Outline: A message that isn't a payment ShowSteward knows is thanked and ignored
    Given Buy Me a Coffee is connected
    When Buy Me a Coffee sends "<what>"
    Then no alert plays
    And Buy Me a Coffee has 0 recent events
    And Buy Me a Coffee doesn't try it again

    Examples:
      | what                                   |
      | a shop purchase that was edited        |
      | a kind of event that is new            |
      | a donation with no amount              |
      | a message that isn't Buy Me a Coffee's |

  @core @donations/bmac-member-from-before
  Scenario: A member from before I connected has no level to change from yet
    Given Buy Me a Coffee is connected
    When Buy Me a Coffee sends "an update of a member from before I connected"
    Then Activity doesn't say "Mossy Owl"
    And no alert plays

  @core @donations/bmac-relay-online
  Scenario: The relay thanks Buy Me a Coffee for all that comes to my link, so that it never stops sending
    Given the relay runs as it does online, and I have a Buy Me a Coffee link
    When these come to the relay, in this order:
      | what                                   | to               |
      | a donation                             | my link          |
      | the same donation again                | my link          |
      | its own test                           | my link          |
      | its own test again                     | my link          |
      | a donation with no amount              | my link          |
      | a message that isn't Buy Me a Coffee's | my link          |
      | a message that is too long to read     | my link          |
      | a donation                             | somebody's guess |
    Then the relay answered, and held after each:
      | what                                   | answer       | messages |
      | a donation                             | thank you    | 1        |
      | the same donation again                | thank you    | 1        |
      | its own test                           | thank you    | 2        |
      | its own test again                     | thank you    | 3        |
      | a donation with no amount              | thank you    | 3        |
      | a message that isn't Buy Me a Coffee's | thank you    | 3        |
      | a message that is too long to read     | thank you    | 3        |
      | a donation                             | nothing here | 3        |

  @core @donations/bmac-tests-of-later
  Scenario Outline: A test of what happens later says it is a test, and nothing else hears of it
    Given Buy Me a Coffee is connected
    When Buy Me a Coffee sends "<what>"
    Then Buy Me a Coffee's recent events say "<words>"
    And Activity doesn't say "membership"
    And no alert plays

    Examples:
      | what                             | words                                         |
      | a test of a member's new level   | A test: Mossy Owl changed to Gold             |
      | a test of a cancelled membership | A test: Mossy Owl cancelled their membership |

  @core @donations/bmac-nothing-private-kept
  Scenario: The relay throws away email and postal addresses, and locks the rest
    Given Buy Me a Coffee is connected
    And I closed ShowSteward
    And Buy Me a Coffee sends these with every payment:
      | words              |
      | kettle@example.com |
      | 12 Harbour Street  |
    When Kettle_Kat pays £30.00 on Buy Me a Coffee for "a commission"
    Then the relay has kept none of these:
      | words              |
      | kettle@example.com |
      | 12 Harbour Street  |
    And nobody can read these at the relay:
      | words      |
      | Kettle_Kat |

  @screen @donations/bmac-page
  Scenario: The Buy Me a Coffee page takes me from my link to Connected by itself
    Given Buy Me a Coffee can be connected in this version
    And I am on the Buy Me a Coffee page
    When I press "Make my link"
    Then the page says:
      | words                             |
      | Waiting for Buy Me a Coffee       |
      | Copy your ShowSteward link        |
      | Make a webhook on Buy Me a Coffee |
      | Send a test from Buy Me a Coffee  |
    When I press "Copy"
    And I press "Open Buy Me a Coffee's integrations page"
    Then I am told "Link copied"
    And I have copied my Buy Me a Coffee link
    And "https://studio.buymeacoffee.com/integrations" opens in my browser
    When I send a test of £5.00 from Buy Me a Coffee
    Then the page says "Connected"

  @screen @donations/bmac-page-connected
  Scenario: The page of my connected Buy Me a Coffee shows payments, hidden notes and what became of a membership
    Given Buy Me a Coffee is connected
    And Rookwood joined "Silver" on Buy Me a Coffee for £5.00
    When Kettle_Kat donates £5.00 on Buy Me a Coffee with the hidden note "Just for you"
    And Rookwood cancels on Buy Me a Coffee
    And I open the Buy Me a Coffee page
    Then the page says:
      | words                                                         |
      | £5.00 from Kettle_Kat, 1 coffee. 2 events this month.       |
      | Kettle_Kat donated £5.00                                      |
      | 1 coffee · "Just for you" (hidden note)                      |
      | Rookwood cancelled their membership                           |
      | Stored locally on this PC for 30 days. We have no access to it |
    When all the alerts have played
    And I choose "Wishlist gift" for "What to test"
    And I press "Test"
    Then the wishlist gift alert plays with "put £5.00 towards"

  @screen @donations/bmac-in-setup
  Scenario: Setup has the same three steps for Buy Me a Coffee as its page
    Given Buy Me a Coffee can be connected in this version
    When I open "Donations" in setup
    And I press "Connect Buy Me a Coffee"
    Then the page says:
      | words                             |
      | Copy your ShowSteward link        |
      | Make a webhook on Buy Me a Coffee |
      | Send a test from Buy Me a Coffee  |
    When I send a test of £5.00 from Buy Me a Coffee
    Then "Buy Me a Coffee" says "Connected"

  @screen @donations/bmac-in-integrations
  Scenario: Buy Me a Coffee is among the services I can connect, in Integrations and in setup
    Given nothing on the Integrations page is connected
    When I open the Integrations page
    Then "Buy Me a Coffee" says "You paste one link into Buy Me a Coffee."
    When I press "Connect Buy Me a Coffee"
    Then the Buy Me a Coffee page opens
    And I can press "Make my link"
    When I open "Donations" in setup
    Then I can press "Connect Buy Me a Coffee"

  @by-hand @donations/real-bmac @to-build
  Scenario: The real Buy Me a Coffee, with its own test button
    Given I made a webhook on Buy Me a Coffee with my link, with every event ticked
    When I press "Send test event" on Buy Me a Coffee for a donation
    Then the Donation alert plays on stream within a few seconds
    And the Buy Me a Coffee page changes to "Connected" by itself
    When I send its test for a membership, a shop purchase, a commission and a wishlist payment
    Then each plays its own alert
    When I press the same test a second time
    Then it plays a second time

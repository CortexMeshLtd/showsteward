Feature: Throne, gifts from my wishlist

  @core @donations/throne-gift
  Scenario: A viewer buys me a gift, and the stream sees who, what and its picture, never the price
    Given Throne is connected
    And "Goal bar" counts donations, and is at "£0 of £100"
    When Kettle_Kat buys me "Microphone arm" for £40.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Microphone arm"
    And viewers see the picture of "Microphone arm"
    And viewers don't see "£40.00"
    And Throne's recent events are:
      | who        | amount | for            |
      | Kettle_Kat | £40.00 | Microphone arm |
    And "Goal bar" is at "£0 of £100"

  @core @donations/throne-surprise
  Scenario: A surprise gift stays a surprise, for me and for chat
    Given Throne is connected
    When Rookwood buys me the surprise gift "Cat ears" for £15.00 on Throne
    Then Rookwood's wishlist gift alert plays with "a surprise gift"
    And viewers don't see any of these:
      | words    |
      | Cat ears |
      | £15.00   |
    And viewers don't see the picture of "Cat ears"
    And Throne's recent events are:
      | who      | amount | for             |
      | Rookwood |        | a surprise gift |
    And "Cat ears" is nowhere on my PC

  @core @donations/throne-chipping-in
  Scenario: Viewers chip in for something big, and it plays again when it is fully paid for
    Given Throne is connected
    When SubSam puts £5.00 towards "Camera" on Throne
    Then SubSam's wishlist gift alert plays with "SubSam put £5.00 towards Camera"
    When all the alerts have played
    And "Camera" is fully funded on Throne
    Then the wishlist gift alert plays with "Camera is fully funded"
    And viewers don't see "Someone"
    And Throne's recent events are:
      | who    | amount | for                 |
      |        |        | Camera fully funded |
      | SubSam | £5.00  | towards Camera      |

  @core @donations/throne-surprise-funded
  Scenario: A surprise that viewers paid for together is fully funded, and still a surprise
    Given Throne is connected
    When the surprise gift "Cat ears" is fully funded on Throne
    Then the wishlist gift alert plays with "A surprise gift is fully funded"
    And viewers don't see "Cat ears"

  @core @donations/throne-message-held
  Scenario: A gift's message is for my dashboard only, until Throne's private messages have been tried
    Given Throne is connected
    When Kettle_Kat buys me "Microphone arm" for £40.00 on Throne, with "Happy birthday!"
    Then Kettle_Kat's wishlist gift alert plays with "Microphone arm"
    And viewers don't see "Happy birthday!"
    And Throne's recent events are:
      | who        | amount | for            | message         |
      | Kettle_Kat | £40.00 | Microphone arm | Happy birthday! |

  @core @donations/throne-not-for-mods
  Scenario: My moderators see that a gift came, and not what it cost or its message
    Given Throne is connected
    And ModMina is "Trusted" in my mod view
    And ModMina opened my mod view
    When Kettle_Kat buys me "Mug" for £9.00 on Throne, with "Happy birthday!"
    Then Activity says 'Kettle_Kat bought you Mug, £9.00 · "Happy birthday!"'
    And ModMina can see "Kettle_Kat bought Mug" in my mod view
    And ModMina can't see "£9.00" in my mod view
    And ModMina can't see "Happy birthday!" in my mod view

  @core @donations/throne-names
  Scenario: A viewer who hid their name on Throne, and hiding every name myself
    Given Throne is connected
    And SubSam asked Throne to keep them private
    When SubSam buys me "Mug" for £9.00 on Throne
    Then somebody's wishlist gift alert plays with "Mug"
    And viewers see "Someone"
    When all the alerts have played
    And I change my Throne settings to:
      | setting                | is |
      | Hide supporters' names | on |
    And Rookwood buys me "Desk lamp" for £20.00 on Throne
    Then somebody's wishlist gift alert plays with "Desk lamp"
    And viewers see "Someone"
    And Rookwood isn't in Throne's recent events

  @core @donations/throne-listed-only
  Scenario Outline: A gift that plays no alert is still listed
    Given Throne is connected
    And <why>
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then no alert plays
    And Throne's recent events are:
      | who        | amount | for | why it was only listed |
      | Kettle_Kat | £9.00  | Mug | <words>                |

    Examples:
      | why                                                             | words                                       |
      | I turned off the wishlist gift alert                            | Your "Wishlist gift" alert is switched off. |
      | my Throne settings have "Play alerts for what Throne sends" off | Alert switched off for Throne               |

  @core @donations/throne-sent-twice
  Scenario: Throne sends the same gift twice, and it plays once
    Given Throne is connected
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    When all the alerts have played
    And Throne sends the last donation again
    Then no alert plays
    And Throne has 1 recent event

  @core @donations/throne-other-currency
  Scenario: A gift in another currency is listed as Throne sent it
    Given Throne is connected
    When Kettle_Kat buys me "Mug" for US$10.99 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    And Throne's recent events are:
      | who        | amount   | for |
      | Kettle_Kat | US$10.99 | Mug |

  @core @donations/throne-no-picture
  Scenario: The item's picture doesn't arrive in time, and the alert plays with a gift icon
    Given Throne is connected
    And Throne's pictures can't be fetched
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    And viewers see a gift icon in place of the picture

  @core @donations/throne-not-money
  Scenario: Gifts are thanked in my recap and counted as gifts, never as money
    Given Throne is connected
    And my stream started
    And I have the widget "Event list"
    And alerts are held
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    And SubSam puts £5.00 towards "Camera" on Throne
    And "Camera" is fully funded on Throne
    And I press "Catch up in one"
    Then the catch-up alert plays with "2 wishlist gifts"
    When all the alerts have played
    Then on stream, "Event list" has:
      | words                           |
      | Camera is fully funded          |
      | SubSam put £5.00 towards Camera |
      | Kettle_Kat bought Mug           |
    When my stream ends
    Then my recap thanks Kettle_Kat for "Mug"
    And my recap's donations come to £0.00

  @core @donations/throne-while-closed
  Scenario: A gift bought while ShowSteward was closed is there when I open it
    Given Throne is connected
    And I closed ShowSteward
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    And 2 hours pass
    And I start ShowSteward
    Then Throne's recent events are:
      | who        | amount | for |
      | Kettle_Kat | £9.00  | Mug |

  @core @donations/throne-relay-away
  Scenario: The relay can't be reached, and I am told that a gift bought meanwhile may be lost
    Given Throne is connected
    When the relay can't be reached
    And 1 minute passes
    Then I am told "ShowSteward can't reach its relay just now. Gifts the relay already has will arrive when it reconnects. One bought while the relay itself can't be reached may be lost: check Throne."
    And I am warned "ShowSteward keeps trying. Gifts the relay already has will arrive when it reconnects. One bought while the relay itself can't be reached may be lost: check Throne."

  @core @donations/throne-connecting
  Scenario: Connecting Throne, from my Twitch sign-in to the first gift
    Given Throne can be connected in this version
    And I am not signed in to Twitch
    When I ask for my Throne link
    Then I am told "Sign in to Twitch first. ShowSteward's relay makes a Throne link only for a Twitch account, so that nobody can flood it with pretend ones."
    And I have no Throne link
    When I sign in to Twitch as "KettleTV"
    And I ask for my Throne link
    Then ShowSteward is waiting for Throne
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Throne is connected
    And Kettle_Kat's wishlist gift alert plays with "Mug"
    When all the alerts have played
    And I disconnect Throne
    Then my old Throne link no longer works
    And Throne's recent events are:
      | who        | amount | for |
      | Kettle_Kat | £9.00  | Mug |

  @core @donations/throne-pretend-gift
  Scenario Outline: A gift that Throne didn't send, or sent more than a day ago, is ignored
    Given Throne is connected
    When somebody sends <what> to my Throne link
    Then no alert plays
    And Throne has 0 recent events
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"

    Examples:
      | what                                                |
      | a pretend gift that Throne didn't sign              |
      | a real gift from Throne that is more than a day old |

  @core @donations/throne-other-account
  Scenario: My link belongs to the Throne account of its first gift
    Given Throne is connected
    When somebody sends a real gift for another Throne account to my Throne link
    Then no alert plays
    And Throne has 0 recent events
    And I am told "One gift sent to your Throne link was for another Throne account and was ignored. If you have changed your Throne account, make a new link and paste it into Throne."

  @core @donations/throne-new-link
  Scenario: A new link stops the old one at once
    Given Throne is connected
    When I make a new Throne link
    Then ShowSteward is waiting for Throne
    When SubSam buys me "Mug" for £9.00 through my old Throne link
    Then no alert plays
    When Rookwood buys me "Desk lamp" for £20.00 on Throne
    Then Rookwood's wishlist gift alert plays with "Desk lamp"
    And Throne is connected

  @core @donations/throne-nothing-private-kept
  Scenario: The relay keeps only what ShowSteward shows me
    Given Throne is connected
    And I closed ShowSteward
    And Throne sends these with every payment:
      | words              |
      | kettle@example.com |
      | 12 Harbour Street  |
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then the relay has kept none of these:
      | words              |
      | kettle@example.com |
      | 12 Harbour Street  |
    And nobody can read these at the relay:
      | words      |
      | Kettle_Kat |
      | Mug        |

  @core @donations/throne-odd-gift
  Scenario Outline: Something is missing from what Throne says of a gift, and it plays with what there is
    Given Throne is connected
    When Kettle_Kat buys me "Mug" for £9.00 on Throne, and it <is odd>
    Then somebody's wishlist gift alert plays with "<words>"
    And Throne's recent events are:
      | who   | amount   | for   |
      | <who> | <amount> | <for> |

    Examples: One that doesn't say is taken for a surprise, as one that is spoilt can't be put right
      | is odd                               | words                                | who        | amount | for             |
      | doesn't say whether it is a surprise | Kettle_Kat sent a surprise gift      | Kettle_Kat |        | a surprise gift |
      | doesn't say what it cost             | Kettle_Kat bought you Mug            | Kettle_Kat |        | Mug             |
      | says it cost "lots"                  | Kettle_Kat bought you Mug            | Kettle_Kat |        | Mug             |
      | doesn't say what it is               | Kettle_Kat bought you a gift         | Kettle_Kat | £9.00  | a gift          |
      | doesn't say who it is from           | Someone bought you Mug               | Someone    | £9.00  | Mug             |
      | is only chipping in for a surprise   | Kettle_Kat put £9.00 towards a surprise gift | Kettle_Kat | £9.00  | towards a surprise gift |
      | has a very long name for it          | Kettle_Kat bought you Mug and saucer | Kettle_Kat | £9.00  | Mug and saucer and saucer and saucer and saucer and saucer… |

  @core @donations/throne-no-gift
  Scenario Outline: What is no gift of mine does nothing, and the next gift still plays
    Given Throne is connected
    When somebody sends <what> to my Throne link
    Then no alert plays
    And Throne has 0 recent events
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"

    Examples:
      | what                                                                   |
      | a real gift whose price somebody changed on its way                    |
      | a real gift from Throne that says it was sent more than a day from now |
      | a gift from Throne that doesn't say whose wishlist it is from          |
      | word from Throne that somebody chipped in, but not how much            |
      | word from Throne of something that is no gift                          |
      | something from Throne that can't be read                               |

  @core @donations/throne-late-gift
  Scenario: A gift that took Throne a whole day to send still plays
    Given Throne is connected
    When Kettle_Kat buys me "Mug" for £9.00 on Throne, which takes 24 hours to send it
    Then Kettle_Kat's wishlist gift alert plays with "Mug"

  @core @donations/throne-picture-kinds
  Scenario Outline: The item's picture is on stream, whatever kind it is and wherever Throne has moved it
    Given Throne is connected
    And Throne's pictures are <so>
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    And viewers see the picture of "Mug"

    Examples:
      | so                     |
      | JPEGs                  |
      | GIFs                   |
      | WebPs                  |
      | AVIFs                  |
      | at another address now |

  @core @donations/throne-picture-refused
  Scenario Outline: What isn't a safe picture never gets on my stream, and the alert plays with a gift icon
    Given Throne is connected
    And Throne's pictures are <so>
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    And viewers see a gift icon in place of the picture

    Examples:
      | so                                                  |
      | web pages                                           |
      | too big                                             |
      | gone                                                |
      | on a site that isn't secure                         |
      | at another address now, on a site that isn't secure |
      | always at another address                           |
      | on my own network                                   |

  @core @donations/throne-pictures-back
  Scenario: Throne's picture site stops answering, and holds up one gift and not every one after it
    Given Throne is connected
    And Throne's pictures can't be fetched
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    When all the alerts have played
    And SubSam buys me "Teapot" for £12.00 on Throne
    Then SubSam's wishlist gift alert plays with "Teapot"
    And ShowSteward has asked for 1 of Throne's pictures
    When all the alerts have played
    And Throne's pictures can be fetched again
    And 2 minutes pass
    And Rookwood buys me "Desk lamp" for £20.00 on Throne
    Then Rookwood's wishlist gift alert plays with "Desk lamp"
    And viewers see the picture of "Desk lamp"

  @core @donations/throne-replayed
  Scenario: I play a gift again the next day, and its picture is there again
    Given Throne is connected
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    And all the alerts have played
    And I close ShowSteward
    And 24 hours pass
    And I start ShowSteward
    And I replay Kettle_Kat's wishlist gift alert
    Then Kettle_Kat's wishlist gift alert plays with "Mug"
    And viewers see the picture of "Mug"

  @core @donations/wishlist-gift-own-words
  Scenario: I write the alert's words myself, and the price and the message stay off my stream whatever I write
    Given Throne is connected
    When I change the wishlist gift alert to have:
      | what         | is                                             |
      | A gift       | Look what {user} sent: {item} {amount}{message} |
      | Fully funded | {item} is paid for                             |
    And Kettle_Kat buys me "Mug" for £9.00 on Throne, with "Happy birthday!"
    Then Kettle_Kat's wishlist gift alert plays with "Look what Kettle_Kat sent: Mug"
    And viewers don't see any of these:
      | words           |
      | £9.00           |
      | Happy birthday! |
    When all the alerts have played
    And "Camera" is fully funded on Throne
    Then the wishlist gift alert plays with "Camera is paid for"
    And the wishlist gift alert has:
      | what            | is                                             |
      | A gift          | Look what {user} sent: {item} {amount}{message} |
      | A surprise gift | {user} sent a surprise gift                    |
      | Chipping in     | {user} put {amount} towards {item}             |
      | Fully funded    | {item} is paid for                             |

  @core @donations/throne-told
  Scenario: ShowSteward tells me of every gift, with what it cost
    Given Throne is connected
    And every kind of message is on
    When Kettle_Kat buys me "Mug" for £9.00 on Throne, with "Enjoy!"
    Then I am told "Kettle_Kat bought you Mug, £9.00"
    When Rookwood buys me the surprise gift "Cat ears" for £15.00 on Throne
    Then I am told "Rookwood sent a surprise gift"
    When SubSam puts £5.00 towards "Camera" on Throne
    Then I am told "SubSam put £5.00 towards Camera"
    When "Camera" is fully funded on Throne
    Then I am told "Camera is fully funded"
    And Activity says "Camera is fully funded"
    And Activity says "SubSam put £5.00 towards Camera"
    And Activity says "Rookwood sent a surprise gift"
    And Activity says 'Kettle_Kat bought you Mug, £9.00 · "Enjoy!"'
    And Activity doesn't say "Cat ears"

  @screen @donations/throne-page
  Scenario: The Throne page takes me from my link to Connected by itself
    Given Throne can be connected in this version
    And I am on the Throne page
    When I press "Make my link"
    Then the page says:
      | words                                                                 |
      | Waiting for your first gift                                           |
      | Copy your ShowSteward link                                            |
      | Paste it into Throne                                                  |
      | This page says Connected when your first gift arrives                 |
      | The relay's backups go back 30 days, and what is in them stays locked |
      | keeps only what ShowSteward shows you                                 |
    When I press "Copy"
    And I press "Open Throne's integrations page"
    Then I am told "Link copied"
    And I have copied my Throne link
    And "https://throne.com/profile/integrations" opens in my browser
    When Kettle_Kat buys me "Mug" for £9.00 on Throne
    Then the page says "Connected"
    And the page says "Kettle_Kat bought you Mug"
    And the page says "a gift's message stays off your stream"

  @screen @donations/throne-tests
  Scenario Outline: The Throne page tests each of the alert's four wordings
    Given Throne is connected
    And I am on the Throne page
    When I choose "<what>" for "What to test"
    And I press "Test"
    Then the wishlist gift alert plays with "<words>"
    And Throne has 0 recent events

    Examples:
      | what            | words                |
      | A gift          | bought you           |
      | A surprise gift | sent a surprise gift |
      | Chipping in     | put £5.00 towards    |
      | Fully funded    | is fully funded      |

  @screen @donations/throne-in-integrations
  Scenario: Throne is among the services I can connect, in Integrations and in setup
    Given nothing on the Integrations page is connected
    When I open the Integrations page
    Then "Throne" says "Gifts from your wishlist. You paste one link into Throne."
    When I press "Connect Throne"
    Then the Throne page opens
    And I can press "Make my link"
    When I open "Donations" in setup
    Then I can press "Connect Throne"

  @screen @donations/wishlist-gift-alert-row
  Scenario: The Wishlist gift alert is in Alerts, and the words of each of its four wordings can be changed
    When I open the Alerts page
    Then "Wishlist gift" says "Someone buys you a gift on Throne"
    When I open the wishlist gift alert
    Then the page has these to change:
      | words           | is                                 |
      | A gift          | {user} bought you {item}           |
      | A surprise gift | {user} sent a surprise gift        |
      | Chipping in     | {user} put {amount} towards {item} |
      | Fully funded    | {item} is fully funded             |
    And the page has no "Sizes for bigger gifts"

  @core @donations/wishlist-gift-rules
  Scenario Outline: A rule can start from a gift, from chipping in, or from fully funded
    Given Throne is connected
    And I have the rule "Thanks", with:
      | what        | is                   |
      | Starts from | <starts from>        |
      | Does        | Say "<says>" in chat |
    When <what happens>
    Then ShowSteward says "<said>" in chat

    Examples:
      | starts from                     | says                             | what happens                                 | said                              |
      | A viewer buys a wishlist gift   | Thank you {user} for the {item}! | Kettle_Kat buys me "Mug" for £9.00 on Throne | Thank you Kettle_Kat for the Mug! |
      | A viewer chips in for a gift    | {user} chipped in {amount}!      | SubSam puts £5.00 towards "Camera" on Throne | SubSam chipped in £5.00!          |
      | A wishlist gift is fully funded | The {item} is fully funded!      | "Camera" is fully funded on Throne           | The Camera is fully funded!       |

  @core @donations/wishlist-gift-after-update
  Scenario: A set-up from before this version gets the Wishlist gift alert, switched on
    Given my set-up is from the version before Throne
    When I start ShowSteward
    Then my alerts have "Wishlist gift", switched on

  @core @real-overlay @donations/wishlist-gift-every-theme
  Scenario Outline: The Wishlist gift alert has its own look in every theme, and fits with a long name and a long item
    Given Throne is connected
    And the theme "<theme>" is on stream
    When somebody with a name of 25 letters buys me an item of 80 letters on Throne
    Then viewers see "bought you"
    And nothing reaches out of the card
    And the wishlist gift alert has the item's picture on stream

    Examples:
      | theme            |
      | Marquee          |
      | Clean            |
      | Neon             |
      | Cosy             |
      | Ammo crate       |
      | Paintball        |
      | Standing stone   |
      | Stained glass    |
      | Patchwork        |
      | Blueprint        |
      | Night tape       |
      | Bramble          |
      | Pit board        |
      | Heritage stripes |

  @by-hand @donations/real-throne @to-build
  Scenario: A real gift on the real Throne
    Given I pasted my link into Throne's integrations page
    When I buy myself the cheapest thing on my wishlist from another account, with a message marked private
    Then the Wishlist gift alert plays on stream within a few seconds
    And the Throne page changes to "Connected" by itself
    And I note whether the private message reached my dashboard
    When I press Throne's own test alert button
    Then I note whether anything arrives in ShowSteward

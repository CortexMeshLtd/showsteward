Feature: Ko-fi, by a link I paste into it once

  @core @41/make-kofi-link @41/send-test-from-kofi
  Scenario: Connecting Ko-fi, from my Twitch sign-in to the first donation
    Given I am not signed in to Twitch
    When I ask for my Ko-fi link
    Then I am told "Sign in to Twitch first. ShowSteward's relay makes a Ko-fi link only for a Twitch account, so that nobody can flood it with pretend ones."
    And I have no Ko-fi link
    When I sign in to Twitch as "KettleTV"
    And I ask for my Ko-fi link
    Then ShowSteward is waiting for Ko-fi
    When I ask for my Ko-fi link
    Then my Ko-fi link is the one I had
    When I send a test of £3.00 from Ko-fi
    Then Ko-fi is connected
    And somebody's donation alert plays with "£3.00"
    And Ko-fi's recent events are:
      | who    | amount |
      | a test | £3.00  |
    When all the alerts have played
    And I disconnect Twitch
    And Kettle_Kat donates £5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays with "£5.00"
    And Ko-fi counts 1 event this month

  @core @donations/no-kofi-link-says-why
  Scenario Outline: When no link can be made, I am told why
    Given I am signed in to Twitch
    And the relay makes no link, because of "<trouble>"
    When I ask for my Ko-fi link
    Then I am told "<words>"
    And I have no Ko-fi link

    Examples:
      | trouble                                     | words                                                                                                                                                                          |
      | too many links from my internet connection  | Too many links have been made from your internet connection. Wait a few minutes, then try again.                                                                               |
      | too many links for my Twitch account today  | Too many links have been made for your Twitch account today. Try again tomorrow.                                                                                               |
      | Twitch not answering the relay              | ShowSteward's relay couldn't reach Twitch to check your sign-in. Try again in a few minutes.                                                                                   |
      | the relay being down while my internet works | ShowSteward's relay isn't answering just now. Your internet connection is working, so there is nothing to fix on your side: try again in a few minutes.                       |
      | no answer, and no sign of my internet either | ShowSteward can't reach its relay. If other sites work on this PC, the relay is down for now: try again in a few minutes.                                                     |

  @core @41/new-link-stops-old @41/disconnect-keeps-list
  Scenario: A new link stops the old one at once, and disconnecting stops it too
    Given Ko-fi is connected
    And Kettle_Kat donated £5.00 on Ko-fi
    When I make a new Ko-fi link
    Then ShowSteward is waiting for Ko-fi
    When SubSam donates £9.00 through my old Ko-fi link
    Then no alert plays
    When Rookwood donates £3.00 on Ko-fi
    Then Rookwood's donation alert plays with "£3.00"
    And Ko-fi is connected
    When I disconnect Ko-fi
    Then my old Ko-fi link no longer works
    And Ko-fi's recent events are:
      | who        | amount |
      | Rookwood   | £3.00  |
      | Kettle_Kat | £5.00  |
    When I ask for my Ko-fi link
    Then my Ko-fi link isn't the one I had

  @core @donations/cannot-tell-if-link-changed
  Scenario: The relay goes quiet while I change my link
    Given Ko-fi is connected
    And the relay doesn't answer
    When I make a new Ko-fi link
    Then I am told "The relay didn't answer, so ShowSteward can't tell whether your old link still works. Try again when you're back online."

  @core @donations/disconnect-kofi-offline
  Scenario: Disconnecting works while the relay can't be reached
    Given Ko-fi is connected
    And the relay can't be reached
    When I disconnect Ko-fi
    Then Ko-fi isn't connected
    When the relay answers again
    Then my old Ko-fi link no longer works
    And Ko-fi isn't connected

  @core @donations/pretend-kofi-message
  Scenario: Somebody who has seen my link sends a pretend donation
    Given Ko-fi is connected
    When somebody sends a pretend donation of £500.00 to my Ko-fi link
    Then no alert plays
    And Ko-fi has 0 recent events
    And I am told "One message to your Ko-fi link had the wrong verification token and was ignored. If you changed the token on Ko-fi, donations can't get through until you make a new link. If you didn't, nothing was lost and real donations still arrive, but someone else has seen the link, so make a new one."
    When Kettle_Kat donates £5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays with "£5.00"
    And Ko-fi is connected

  @core @donations/kofi-token-changed
  Scenario: I changed the verification token on Ko-fi, and a new link puts it right
    Given Ko-fi is connected
    And I changed the verification token on Ko-fi's website
    When Kettle_Kat donates £5.00 on Ko-fi
    Then no alert plays
    And I am told "One message to your Ko-fi link had the wrong verification token and was ignored. If you changed the token on Ko-fi, donations can't get through until you make a new link. If you didn't, nothing was lost and real donations still arrive, but someone else has seen the link, so make a new one."
    When ShowSteward restarts
    And Rookwood donates £3.00 on Ko-fi
    Then I am told "2 messages to your Ko-fi link had the wrong verification token and were ignored."
    When I make a new Ko-fi link
    Then ShowSteward is waiting for Ko-fi
    When Rookwood donates £3.00 on Ko-fi
    Then Rookwood's donation alert plays with "£3.00"

  @core @donations/kofi-link-not-used-for-months
  Scenario: I come back after more than 90 days away
    Given Ko-fi is connected
    And I closed ShowSteward
    When 91 days pass
    And I start ShowSteward
    Then I am told "The relay no longer accepts your Ko-fi link. Make a new link and paste it into Ko-fi."
    When I make a new Ko-fi link
    Then ShowSteward is waiting for Ko-fi

  @core @donations/kofi-key-gone
  Scenario Outline: The key to my link is gone, or belongs to another link
    Given Ko-fi is connected
    And I closed ShowSteward
    And my password store has "<key>" for Ko-fi
    When I start ShowSteward
    And Kettle_Kat donates £5.00 on Ko-fi
    Then I am told "<words>"
    And no alert plays

    Examples:
      | key                | words                                                                                                                                                                    |
      | nothing            | The key to your Ko-fi link is no longer in this computer's password store, so ShowSteward can't collect your donations. Make a new link and paste it into Ko-fi.          |
      | another link's key | Donations are reaching your Ko-fi link, but ShowSteward no longer has the key that opens them. Make a new link and paste it into Ko-fi.                                   |

  @core @donations/kofi-password-store-unread
  Scenario: My password store can't be read for a while
    Given Ko-fi is connected
    And I closed ShowSteward
    And my password store can't be read
    When I start ShowSteward
    Then I am told "ShowSteward couldn't read your Ko-fi link from this computer's password store. Choose Connect again to try once more, or make a new link."
    When my password store can be read
    Then Ko-fi is connected
    And my Ko-fi link is the one I had

  @core @41/second-copy-takes-over
  Scenario: A second copy of ShowSteward takes my Ko-fi donations, and I take them back
    Given Ko-fi is connected
    When a second copy of ShowSteward opens with my Ko-fi link
    Then I am told "Another copy of ShowSteward is collecting your Ko-fi donations now. To have them here, close it, then choose Connect again."
    When the second copy of ShowSteward closes
    And I connect Ko-fi
    Then Ko-fi is connected
    When Kettle_Kat donates £5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays with "£5.00"

  @core @donations/fourth-kofi-link
  Scenario: A fourth link takes the place of the oldest
    Given 3 copies of ShowSteward have a Ko-fi link for my Twitch account
    When a fourth copy asks for a Ko-fi link for my Twitch account
    Then the links of these copies work:
      | copy   |
      | second |
      | third  |
      | fourth |
    And the link of the first copy no longer works

  @screen @44/kofi-set-up-by-link @donations/half-set-up-carry-on
  Scenario: The Ko-fi page takes me from my link to Connected by itself
    Given Ko-fi isn't connected
    And I am on the Ko-fi page
    When I press "Make my link"
    Then the page says:
      | words                      |
      | Waiting for Ko-fi          |
      | Copy your ShowSteward link |
      | Paste it into Ko-fi        |
      | Send a test from Ko-fi     |
    When I press "Copy"
    And I press "Open Ko-fi's API page"
    Then I am told "Link copied"
    And I have copied my Ko-fi link
    And "https://ko-fi.com/manage/webhooks" opens in my browser
    When I open the Integrations page
    Then "Ko-fi" says "Waiting for Ko-fi"
    When I press "Carry on" on "Ko-fi"
    Then the Ko-fi page opens
    When I send a test of £3.00 from Ko-fi
    Then the page says "Connected"

  @screen @44/make-new-link
  Scenario: Making a new link on the page, or keeping the one I have, or stopping half way
    Given Ko-fi is connected
    When I open the Ko-fi page
    Then the page says "Nothing from Ko-fi in the last 30 days"
    When I press "Make a new link"
    Then I am asked "Make a new Ko-fi link?"
    And "Make a new Ko-fi link?" says "The current link stops working straight away."
    When I answer "Keep the current link"
    Then the page says "Connected"
    And ShowSteward isn't asked to do anything
    When I press "Make a new link"
    And I answer "Make a new link"
    Then I am told "New link made. Paste it into Ko-fi to finish."
    And the page says "Waiting for Ko-fi"
    When I press "Stop setting up"
    And I answer "Disconnect"
    Then the page says "Not connected"

  @by-hand @donations/real-kofi-set-up @41a/donation-through-relay @41a/new-link-stops-old @41a/disconnect-removes-link @to-build
  Scenario: The real Ko-fi, from my first link to none
    Given I pasted my link into the box "Webhook URL" on Ko-fi's API page
    When I press Ko-fi's own test button for donations
    Then the Donation alert plays on stream within a few seconds
    And the Ko-fi page changes to "Connected" by itself
    When I make a new link in ShowSteward and send a test from Ko-fi
    Then nothing arrives in ShowSteward
    When I paste the new link into Ko-fi and send the test again
    Then it arrives in ShowSteward
    When I disconnect Ko-fi in ShowSteward, leave the link on Ko-fi, and send a test
    Then nothing arrives in ShowSteward
    And Ko-fi says the link doesn't work

  @by-hand @donations/two-real-pcs @to-build
  Scenario: The same set-up open on two PCs
    Given ShowSteward is open on my first PC with Ko-fi connected
    When I open ShowSteward with the same set-up on my second PC
    Then the first PC says "Connect Ko-fi again"
    When I close it on the second PC and press "Connect again" on the first
    Then Ko-fi is connected on the first PC
